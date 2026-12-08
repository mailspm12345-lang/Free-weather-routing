import test from 'node:test';
import assert from 'node:assert/strict';
import {
  apparentToTrueWind,
  applyCurrentVector,
  bearingDeg,
  calculateCpaTcpa,
  destinationPoint,
  distanceNm,
  isPointInPolygon,
} from './navigation';
import {
  createEmptyPolar,
  getOptimalVmg,
  interpolatePolarSpeed,
  parsePolarText,
  serializePolarText,
} from './polar';
import { parseNmeaSentence, verifyNmeaChecksum } from './nmea';
import { analyzeStartLine, calculateLaylines, simulateTackDecision } from './tactics';
import {
  compareLoadedModels,
  inspectWeatherFileHeader,
  parseWeatherCsvOrJson,
  sampleLoadedWeather,
} from './weather';
import { decodeGribToWeatherRecords, readIbmFloat32 } from './grib';
import {
  AEC_DATA_3BYTE,
  AEC_DATA_MSB,
  AEC_DATA_PREPROCESS,
  AEC_DATA_SIGNED,
  AEC_PAD_RSI,
  decodeCcsdsAecGrid,
} from './aec';
import { calculateCandidateRoutesFromRecords } from './routing';
import { deflateRawSync } from 'node:zlib';
import { exportGpx, parseGpx, parseGpxToReplayFrames } from './gpx';
import { exportGeoJson, parseGeoJson, parseKml } from './geojson';
import { parseKapChart } from './kap';
import { parseCalCalibration, parseJprCalibration, parseOziMapCalibration } from './calibration';
import { parseKmzArchive } from './kmz';
import { processSpatialImportBatch } from './chartImporter';
import type { BoatTelemetry, ChartPolygon, PolarTable, StartLineState } from '../types/marine';

const TEST_POLAR: PolarTable = {
  id: 'test-polar',
  boatName: 'Test Yacht',
  boatClass: '40ft',
  sailConfig: 'Main + J2',
  twsColumns: [6, 10, 14, 20],
  twaRows: [36, 42, 60, 90, 120, 150, 180],
  speeds: [
    [4.8, 6.6, 7.3, 7.6],
    [5.5, 7.3, 8.0, 8.3],
    [6.3, 8.1, 8.9, 9.4],
    [6.6, 8.6, 9.9, 11.4],
    [6.0, 8.4, 10.5, 13.6],
    [4.7, 7.1, 9.4, 13.4],
    [3.8, 5.8, 7.9, 11.1],
  ],
  portAsymmetryPct: -1.0,
  seaStateFactor: 1.0,
  crewWeightFactor: 1.0,
};

const TEST_BOAT: BoatTelemetry = {
  timestamp: '2026-01-01T12:00:00Z',
  dataAgeSeconds: 0.2,
  source: 'nmea',
  gpsQuality: '3D_FIX',
  hdop: 0.9,
  position: { lat: 41.48, lon: -71.33 },
  headingTrue: 210,
  cog: 212,
  sog: 7.5,
  bsp: 7.6,
  awa: -24,
  aws: 18.5,
  twa: -40,
  tws: 14.0,
  twd: 250,
  depthMeters: 18.0,
  waterTempC: 15.0,
  rudderAngleDeg: 1.0,
  heelDeg: 15.0,
  pitchDeg: 1.0,
  leewayDeg: 2.0,
  currentSetDeg: 180,
  currentDriftKts: 0.4,
};

test('navigation distance, bearing, and destination round-trip', () => {
  const origin = { lat: 41.48, lon: -71.33 };
  const dest = destinationPoint(origin, 90, 5);
  const d = distanceNm(origin, dest);
  const b = bearingDeg(origin, dest);
  assert.ok(Math.abs(d - 5) < 0.01);
  assert.ok(Math.abs(b - 90) < 0.2);
});

test('apparentToTrueWind and applyCurrentVector calculate physical vectors', () => {
  const tw = apparentToTrueWind({
    awaDeg: 0,
    awsKts: 18,
    bspKts: 6,
    headingTrueDeg: 180,
  });
  assert.ok(Math.abs(tw.twsKts - 12) < 0.01);
  assert.ok(Math.abs(tw.twdDeg - 180) < 0.01);

  const vec = applyCurrentVector({
    headingTrueDeg: 0,
    bspKts: 6,
    currentSetDeg: 90,
    currentDriftKts: 2,
  });
  assert.ok(Math.abs(vec.sogKts - Math.hypot(6, 2)) < 0.01);
});

test('CPA and TCPA detect converging crossing vessel', () => {
  const own = { position: { lat: 41.0, lon: -71.0 }, cog: 0, sog: 10 };
  const tgt = { position: { lat: 41.05, lon: -70.95 }, cog: 270, sog: 10 };
  const { cpaNm, tcpaMin } = calculateCpaTcpa(own, tgt);
  assert.ok(tcpaMin > 0);
  assert.ok(cpaNm < 1.5);
});

test('polar interpolation, empty template, and CSV round-trip', () => {
  const blank = createEmptyPolar({ boatName: 'Blank 36' });
  assert.equal(blank.speeds[0][0], 0);
  const bsp = interpolatePolarSpeed(TEST_POLAR, 14, 42);
  assert.ok(Math.abs(bsp - 8.0) < 0.05);
  const vmg = getOptimalVmg(TEST_POLAR, 14);
  assert.ok(vmg.upwindTwa >= 36 && vmg.upwindTwa <= 52);

  const txt = serializePolarText(TEST_POLAR);
  const parsed = parsePolarText(txt, { boatName: 'RoundTrip' });
  assert.equal(parsed.twsColumns.length, TEST_POLAR.twsColumns.length);
});

test('NMEA 0183 checksum and sentence parsing', () => {
  const body = 'IIMWV,035.5,R,18.2,N,A';
  let xor = 0;
  for (let i = 0; i < body.length; i++) xor ^= body.charCodeAt(i);
  const sentence = `$${body}*${xor.toString(16).toUpperCase().padStart(2, '0')}`;
  assert.equal(verifyNmeaChecksum(sentence), true);
  const parsed = parseNmeaSentence(sentence);
  assert.ok(parsed && Math.abs((parsed.awaDeg ?? 0) - 35.5) < 0.01);
});

test('start line geometry, laylines, and tactical simulation', () => {
  const line: StartLineState = {
    committeeBoat: { lat: 41.484, lon: -71.335 },
    committeePingTime: '12:00:00',
    committeeAccuracyM: 1.2,
    pinEnd: { lat: 41.481, lon: -71.331 },
    pinPingTime: '12:00:00',
    pinAccuracyM: 1.2,
    countdownSeconds: 240,
    timerRunning: false,
    sequencePreset: '5-4-1-0',
    boatLengthM: 12,
  };
  const analysis = analyzeStartLine(line, TEST_BOAT);
  assert.ok(analysis && analysis.lineLengthM > 200);

  const laylines = calculateLaylines({
    boat: TEST_BOAT,
    markPosition: { lat: 41.52, lon: -71.30 },
    markName: 'Windward',
    polar: TEST_POLAR,
  });
  assert.ok(laylines && laylines.distanceToMarkNm > 1);

  const sim = simulateTackDecision({
    boat: TEST_BOAT,
    mark: { lat: 41.52, lon: -71.30 },
    polar: TEST_POLAR,
    windShiftDeg: 10,
    currentDeltaKts: 0,
    delayMinutes: 5,
  });
  assert.ok(sim && sim.optionA.etaMarkMin > 0);
});

test('user weather CSV import, model comparison, and GRIB header check', () => {
  const csv = [
    'modelId,hourOffset,twd,tws,gusts,pressureHpa,waveHeightM,currentSetDeg,currentDriftKts',
    'ECMWF,0,250,14,17,1014,0.8,180,0.4',
    'GFS,0,242,13,16,1013,0.7,180,0.4',
  ].join('\n');
  const records = parseWeatherCsvOrJson(csv);
  assert.equal(records.length, 2);
  const comp = compareLoadedModels(records, { lat: 41.48, lon: -71.33 });
  assert.equal(comp.length, 1);
  assert.equal(comp[0].spreadTwsKts, 1);

  const grib2 = new Uint8Array([0x47, 0x52, 0x49, 0x42, 0, 0, 0, 2]);
  assert.equal(inspectWeatherFileHeader('test.grb2', grib2).detectedFormat, 'GRIB2');
});

test('isochrone routing from loaded weather records avoids land polygon', () => {
  const csv = [
    'modelId,hourOffset,twd,tws,gusts,pressureHpa,waveHeightM,currentSetDeg,currentDriftKts',
    'ECMWF,0,250,15,18,1014,0.9,180,0.3',
  ].join('\n');
  const records = parseWeatherCsvOrJson(csv);
  const land: ChartPolygon = {
    id: 'island',
    name: 'Test Island',
    kind: 'land',
    vertices: [
      { lat: 41.505, lon: -71.32 },
      { lat: 41.505, lon: -71.30 },
      { lat: 41.495, lon: -71.30 },
      { lat: 41.495, lon: -71.32 },
    ],
  };

  const routes = calculateCandidateRoutesFromRecords({
    start: { lat: 41.48, lon: -71.33 },
    destination: { lat: 41.53, lon: -71.29 },
    polar: TEST_POLAR,
    weatherRecords: records,
    avoidPolygons: [land],
    startHourOffset: 0,
  });
  assert.equal(routes.length, 1);
  for (const node of routes[0].nodes) {
    assert.equal(isPointInPolygon(node, land.vertices), false);
  }
});

test('GPX, GeoJSON, and KML import/export round-trips', () => {
  const xml = exportGpx([
    { id: '1', name: 'Start', lat: 41.48, lon: -71.33, type: 'waypoint' },
    { id: '2', name: 'Mark 1', lat: 41.52, lon: -71.30, type: 'mark' },
  ]);
  const wps = parseGpx(xml);
  assert.ok(wps.length >= 2);

  const gpxTrack = `<gpx><trk><trkseg>
    <trkpt lat="41.4800" lon="-71.3300"><time>2026-01-01T12:00:00Z</time></trkpt>
    <trkpt lat="41.4850" lon="-71.3300"><time>2026-01-01T12:03:00Z</time></trkpt>
  </trkseg></trk></gpx>`;
  const frames = parseGpxToReplayFrames(gpxTrack);
  assert.equal(frames.length, 2);
  assert.ok(frames[1].sog > 4);

  const geo = exportGeoJson(wps, []);
  const parsedGeo = parseGeoJson(geo);
  assert.ok(parsedGeo.waypoints.length >= 2);

  const kml = `<kml><Document><Placemark><name>Harbor Reef</name><Polygon><outerBoundaryIs><LinearRing><coordinates>-71.32,41.49,0 -71.31,41.49,0 -71.31,41.50,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>`;
  const parsedKml = parseKml(kml);
  assert.equal(parsedKml.polygons.length, 1);
});

function encodeIbmFloat32(val: number): [number, number, number, number] {
  if (val === 0) return [0, 0, 0, 0];
  const signBit = val < 0 ? 0x80 : 0;
  let absVal = Math.abs(val);
  let exp = 64;
  while (absVal >= 1) {
    absVal /= 16;
    exp++;
  }
  while (absVal < 1 / 16) {
    absVal *= 16;
    exp--;
  }
  const mant = Math.round(absVal * 16777216) & 0xffffff;
  return [
    signBit | (exp & 0x7f),
    (mant >>> 16) & 0xff,
    (mant >>> 8) & 0xff,
    mant & 0xff,
  ];
}

function encodeSignMag16(v: number): [number, number] {
  const neg = v < 0 ? 0x8000 : 0;
  const raw = neg | (Math.abs(v) & 0x7fff);
  return [(raw >>> 8) & 0xff, raw & 0xff];
}

function encodeSignMag24(v: number): [number, number, number] {
  const neg = v < 0 ? 0x800000 : 0;
  const raw = neg | (Math.abs(v) & 0x7fffff);
  return [(raw >>> 16) & 0xff, (raw >>> 8) & 0xff, raw & 0xff];
}

function buildGrib1Message(opts: {
  centerId: number;
  paramCode: number;
  hourOffset: number;
  ni: number;
  nj: number;
  la1: number;
  lo1: number;
  di: number;
  dj: number;
  values: number[];
}): Uint8Array {
  const sec1 = new Uint8Array(28);
  sec1[2] = 28; // len
  sec1[3] = 2; // table version
  sec1[4] = opts.centerId;
  sec1[7] = 0x80; // has GDS
  sec1[8] = opts.paramCode;
  sec1[9] = 105; // fixed height
  sec1[10] = 0;
  sec1[11] = 10;
  sec1[12] = 26;
  sec1[13] = 6;
  sec1[14] = 1;
  sec1[15] = 12;
  sec1[16] = 0;
  sec1[17] = 1; // hour
  sec1[18] = opts.hourOffset;
  sec1[24] = 21;
  const [dHi, dLo] = encodeSignMag16(1); // D = 1 -> / 10
  sec1[26] = dHi;
  sec1[27] = dLo;

  const sec2 = new Uint8Array(32);
  sec2[2] = 32;
  sec2[5] = 0; // lat/lon
  sec2[6] = (opts.ni >>> 8) & 0xff;
  sec2[7] = opts.ni & 0xff;
  sec2[8] = (opts.nj >>> 8) & 0xff;
  sec2[9] = opts.nj & 0xff;
  const la1b = encodeSignMag24(Math.round(opts.la1 * 1000));
  const lo1b = encodeSignMag24(Math.round(opts.lo1 * 1000));
  const la2b = encodeSignMag24(Math.round((opts.la1 - (opts.nj - 1) * opts.dj) * 1000));
  const lo2b = encodeSignMag24(Math.round((opts.lo1 + (opts.ni - 1) * opts.di) * 1000));
  sec2.set(la1b, 10);
  sec2.set(lo1b, 13);
  sec2[16] = 0x80;
  sec2.set(la2b, 17);
  sec2.set(lo2b, 20);
  const diM = Math.round(opts.di * 1000);
  const djM = Math.round(opts.dj * 1000);
  sec2[23] = (diM >>> 8) & 0xff;
  sec2[24] = diM & 0xff;
  sec2[25] = (djM >>> 8) & 0xff;
  sec2[26] = djM & 0xff;
  sec2[27] = 0x00; // +i, -j

  const minVal = Math.min(...opts.values);
  const scaledMin = minVal * 10;
  const nbits = 16;
  const dataBytes = opts.values.length * 2;
  const sec4Len = 11 + dataBytes;
  const sec4 = new Uint8Array(sec4Len);
  sec4[0] = (sec4Len >>> 16) & 0xff;
  sec4[1] = (sec4Len >>> 8) & 0xff;
  sec4[2] = sec4Len & 0xff;
  const [eHi, eLo] = encodeSignMag16(0);
  sec4[4] = eHi;
  sec4[5] = eLo;
  sec4.set(encodeIbmFloat32(scaledMin), 6);
  sec4[10] = nbits;
  for (let i = 0; i < opts.values.length; i++) {
    const x = Math.round(opts.values[i] * 10 - scaledMin);
    sec4[11 + i * 2] = (x >>> 8) & 0xff;
    sec4[11 + i * 2 + 1] = x & 0xff;
  }

  const totalLen = 8 + sec1.length + sec2.length + sec4.length + 4;
  const msg = new Uint8Array(totalLen);
  msg.set([0x47, 0x52, 0x49, 0x42]);
  msg[4] = (totalLen >>> 16) & 0xff;
  msg[5] = (totalLen >>> 8) & 0xff;
  msg[6] = totalLen & 0xff;
  msg[7] = 1;
  let off = 8;
  msg.set(sec1, off);
  off += sec1.length;
  msg.set(sec2, off);
  off += sec2.length;
  msg.set(sec4, off);
  off += sec4.length;
  msg.set([0x37, 0x37, 0x37, 0x37], off);
  return msg;
}

function buildGrib2SimpleMessage(opts: {
  centerId: number;
  discipline: number;
  category: number;
  param: number;
  hourOffset: number;
  ni: number;
  nj: number;
  la1: number;
  lo1: number;
  di: number;
  dj: number;
  values: number[];
}): Uint8Array {
  const sec1 = new Uint8Array(21);
  new DataView(sec1.buffer).setUint32(0, 21, false);
  sec1[4] = 1;
  new DataView(sec1.buffer).setUint16(5, opts.centerId, false);
  new DataView(sec1.buffer).setUint16(12, 2026, false);
  sec1[14] = 6;
  sec1[15] = 1;
  sec1[16] = 12;

  const sec3 = new Uint8Array(72);
  const v3 = new DataView(sec3.buffer);
  v3.setUint32(0, 72, false);
  sec3[4] = 3;
  v3.setUint32(6, opts.ni * opts.nj, false);
  v3.setUint16(12, 0, false);
  v3.setUint32(30, opts.ni, false);
  v3.setUint32(34, opts.nj, false);
  const encCoord = (deg: number) => {
    const mag = Math.round(Math.abs(deg) * 1_000_000);
    return deg < 0 ? (0x80000000 | mag) >>> 0 : mag >>> 0;
  };
  v3.setUint32(46, encCoord(opts.la1), false);
  v3.setUint32(50, encCoord(opts.lo1), false);
  v3.setUint32(55, encCoord(opts.la1 - (opts.nj - 1) * opts.dj), false);
  v3.setUint32(59, encCoord(opts.lo1 + (opts.ni - 1) * opts.di), false);
  v3.setUint32(63, Math.round(opts.di * 1_000_000), false);
  v3.setUint32(67, Math.round(opts.dj * 1_000_000), false);
  sec3[71] = 0x00;

  const sec4 = new Uint8Array(34);
  const v4 = new DataView(sec4.buffer);
  v4.setUint32(0, 34, false);
  sec4[4] = 4;
  v4.setUint16(7, 0, false);
  sec4[9] = opts.category;
  sec4[10] = opts.param;
  sec4[17] = 1; // hour
  v4.setInt32(18, opts.hourOffset, false);
  sec4[22] = 103;
  v4.setInt32(24, 10, false);

  const sec5 = new Uint8Array(21);
  const v5 = new DataView(sec5.buffer);
  v5.setUint32(0, 21, false);
  sec5[4] = 5;
  v5.setUint32(5, opts.values.length, false);
  v5.setUint16(9, 0, false); // Template 5.0 Simple
  const minVal = Math.min(...opts.values);
  const refR = minVal * 100;
  v5.setFloat32(11, refR, false);
  const [eHi, eLo] = encodeSignMag16(0);
  sec5[15] = eHi;
  sec5[16] = eLo;
  const [dHi, dLo] = encodeSignMag16(2); // D = 2 -> / 100
  sec5[17] = dHi;
  sec5[18] = dLo;
  sec5[19] = 16;

  const sec6 = new Uint8Array(6);
  new DataView(sec6.buffer).setUint32(0, 6, false);
  sec6[4] = 6;
  sec6[5] = 255;

  const sec7Len = 5 + opts.values.length * 2;
  const sec7 = new Uint8Array(sec7Len);
  const v7 = new DataView(sec7.buffer);
  v7.setUint32(0, sec7Len, false);
  sec7[4] = 7;
  for (let i = 0; i < opts.values.length; i++) {
    v7.setUint16(5 + i * 2, Math.round(opts.values[i] * 100 - refR), false);
  }

  const totalLen = 16 + sec1.length + sec3.length + sec4.length + sec5.length + sec6.length + sec7.length + 4;
  const msg = new Uint8Array(totalLen);
  msg.set([0x47, 0x52, 0x49, 0x42]);
  msg[6] = opts.discipline;
  msg[7] = 2;
  const mv = new DataView(msg.buffer);
  mv.setUint32(8, 0, false);
  mv.setUint32(12, totalLen, false);
  let off = 16;
  for (const s of [sec1, sec3, sec4, sec5, sec6, sec7]) {
    msg.set(s, off);
    off += s.length;
  }
  msg.set([0x37, 0x37, 0x37, 0x37], off);
  return msg;
}

test('decodes binary GRIB1 IBM360 floats and wind/pressure fields', () => {
  const ibmBytes = new Uint8Array(encodeIbmFloat32(-12.5));
  assert.ok(Math.abs(readIbmFloat32(ibmBytes, 0) - -12.5) < 1e-5);

  // Wind blowing FROM 270° (West) at 10 m/s => +u = +10, +v = 0
  const uMsg = buildGrib1Message({
    centerId: 98, // ECMWF
    paramCode: 33, // UGRD
    hourOffset: 3,
    ni: 2,
    nj: 2,
    la1: 59.5,
    lo1: 18.5,
    di: 0.25,
    dj: 0.25,
    values: [10, 10, 10, 10],
  });
  const vMsg = buildGrib1Message({
    centerId: 98,
    paramCode: 34, // VGRD
    hourOffset: 3,
    ni: 2,
    nj: 2,
    la1: 59.5,
    lo1: 18.5,
    di: 0.25,
    dj: 0.25,
    values: [0, 0, 0, 0],
  });
  const pMsg = buildGrib1Message({
    centerId: 98,
    paramCode: 2, // PRMSL
    hourOffset: 3,
    ni: 2,
    nj: 2,
    la1: 59.5,
    lo1: 18.5,
    di: 0.25,
    dj: 0.25,
    values: [101250, 101250, 101250, 101250],
  });

  const combined = new Uint8Array(uMsg.length + vMsg.length + pMsg.length);
  combined.set(uMsg, 0);
  combined.set(vMsg, uMsg.length);
  combined.set(pMsg, uMsg.length + vMsg.length);

  const out = decodeGribToWeatherRecords(combined, 'ecmwf_test.grb');
  assert.equal(out.summary.editions[0], 1);
  assert.equal(out.summary.modelsDetected[0], 'ECMWF');
  assert.equal(out.records.length, 4);
  assert.equal(out.records[0].hourOffset, 3);
  assert.ok(Math.abs(out.records[0].twd - 270) < 0.2);
  assert.ok(Math.abs(out.records[0].tws - 19.4) < 0.2);
  assert.ok(Math.abs(out.records[0].pressureHpa - 1012.5) < 0.2);
});

test('decodes binary GRIB2 multi-message fields (wind, pressure, waves, currents) and interpolates', () => {
  // 0° wind (North wind blowing South): u = 0, v = -5 m/s (~9.72 kt) at t=+0h, -10 m/s at t=+6h
  const msgs = [
    buildGrib2SimpleMessage({
      centerId: 7, // GFS
      discipline: 0,
      category: 2,
      param: 2, // UGRD
      hourOffset: 0,
      ni: 2,
      nj: 2,
      la1: 41.5,
      lo1: -71.5,
      di: 0.5,
      dj: 0.5,
      values: [0, 0, 0, 0],
    }),
    buildGrib2SimpleMessage({
      centerId: 7,
      discipline: 0,
      category: 2,
      param: 3, // VGRD
      hourOffset: 0,
      ni: 2,
      nj: 2,
      la1: 41.5,
      lo1: -71.5,
      di: 0.5,
      dj: 0.5,
      values: [-5, -5, -5, -5],
    }),
    buildGrib2SimpleMessage({
      centerId: 7,
      discipline: 10,
      category: 0,
      param: 3, // HTSGW
      hourOffset: 0,
      ni: 2,
      nj: 2,
      la1: 41.5,
      lo1: -71.5,
      di: 0.5,
      dj: 0.5,
      values: [1.4, 1.4, 1.4, 1.4],
    }),
    buildGrib2SimpleMessage({
      centerId: 7,
      discipline: 10,
      category: 1,
      param: 2, // UOGRD (+1 m/s East current -> set 90°, ~1.94 kt)
      hourOffset: 0,
      ni: 2,
      nj: 2,
      la1: 41.5,
      lo1: -71.5,
      di: 0.5,
      dj: 0.5,
      values: [1, 1, 1, 1],
    }),
    buildGrib2SimpleMessage({
      centerId: 7,
      discipline: 10,
      category: 1,
      param: 3, // VOGRD
      hourOffset: 0,
      ni: 2,
      nj: 2,
      la1: 41.5,
      lo1: -71.5,
      di: 0.5,
      dj: 0.5,
      values: [0, 0, 0, 0],
    }),
    buildGrib2SimpleMessage({
      centerId: 7,
      discipline: 0,
      category: 2,
      param: 2,
      hourOffset: 6,
      ni: 2,
      nj: 2,
      la1: 41.5,
      lo1: -71.5,
      di: 0.5,
      dj: 0.5,
      values: [0, 0, 0, 0],
    }),
    buildGrib2SimpleMessage({
      centerId: 7,
      discipline: 0,
      category: 2,
      param: 3,
      hourOffset: 6,
      ni: 2,
      nj: 2,
      la1: 41.5,
      lo1: -71.5,
      di: 0.5,
      dj: 0.5,
      values: [-10, -10, -10, -10],
    }),
  ];

  const totalSize = msgs.reduce((a, m) => a + m.length, 0);
  const blob = new Uint8Array(totalSize);
  let off = 0;
  for (const m of msgs) {
    blob.set(m, off);
    off += m.length;
  }

  const out = decodeGribToWeatherRecords(blob, 'gfs_newport.grb2');
  assert.equal(out.summary.editions[0], 2);
  assert.equal(out.summary.modelsDetected[0], 'GFS');
  assert.deepEqual(out.summary.forecastHours, [0, 6]);
  assert.equal(out.records.length, 8);

  const s0 = sampleLoadedWeather(out.records, 'GFS', { lat: 41.25, lon: -71.25 }, 0);
  assert.ok(s0);
  assert.ok(s0.twd >= 359 || s0.twd <= 1);
  assert.ok(Math.abs(s0.tws - 9.7) < 0.2);
  assert.ok(Math.abs(s0.waveHeightM - 1.4) < 0.05);
  assert.ok(Math.abs(s0.currentSetDeg - 90) < 1);
  assert.ok(Math.abs(s0.currentDriftKts - 1.94) < 0.05);

  // Temporal midpoint (+3h) should interpolate between 9.7 kt and 19.4 kt -> ~14.6 kt
  const s3 = sampleLoadedWeather(out.records, 'GFS', { lat: 41.25, lon: -71.25 }, 3);
  assert.ok(s3 && Math.abs(s3.tws - 14.6) < 0.3);
});

test('decodes GRIB2 Template 5.3 complex packing with 2nd-order spatial differencing', () => {
  // Grid 2x2: PRMSL values [1010.0, 1011.0, 1013.0, 1016.0] hPa => in Pa/100 (D=0, R=0, E=0 -> hPa*100 Pa):
  // Let's pack integers X = [1010, 1011, 1013, 1016] with D=-2 (so / 10^-2 = *100 Pa -> 101000..101600 Pa -> 1010..1016 hPa!)
  // 2nd-order diffs: g1=1010, g2=1011, diff[2] = 1013 - 2*1011 + 1010 = 1, diff[3] = 1016 - 2*1013 + 1011 = 1
  // gMin = 1, stored residuals = [0, 0, 0, 0] in 1 group of length 4 with width 0 and ref 0!
  const sec1 = new Uint8Array(21);
  new DataView(sec1.buffer).setUint32(0, 21, false);
  sec1[4] = 1;
  new DataView(sec1.buffer).setUint16(5, 78, false); // DWD ICON
  new DataView(sec1.buffer).setUint16(12, 2026, false);
  sec1[14] = 6;
  sec1[15] = 1;

  const sec3 = new Uint8Array(72);
  const v3 = new DataView(sec3.buffer);
  v3.setUint32(0, 72, false);
  sec3[4] = 3;
  v3.setUint32(6, 4, false);
  v3.setUint16(12, 0, false);
  v3.setUint32(30, 2, false);
  v3.setUint32(34, 2, false);
  v3.setUint32(46, 54_000_000, false);
  v3.setUint32(50, 10_000_000, false);
  v3.setUint32(55, 53_500_000, false);
  v3.setUint32(59, 10_500_000, false);
  v3.setUint32(63, 500_000, false);
  v3.setUint32(67, 500_000, false);

  const sec4 = new Uint8Array(34);
  const v4 = new DataView(sec4.buffer);
  v4.setUint32(0, 34, false);
  sec4[4] = 4;
  sec4[9] = 3; // pressure
  sec4[10] = 1; // PRMSL
  sec4[17] = 1;
  v4.setInt32(18, 0, false);

  const sec5 = new Uint8Array(49);
  const v5 = new DataView(sec5.buffer);
  v5.setUint32(0, 49, false);
  sec5[4] = 5;
  v5.setUint32(5, 4, false);
  v5.setUint16(9, 3, false); // Template 5.3
  v5.setFloat32(11, 0, false); // R = 0
  const [eHi, eLo] = encodeSignMag16(0);
  sec5[15] = eHi;
  sec5[16] = eLo;
  const [dHi, dLo] = encodeSignMag16(-2); // D = -2 => * 100
  sec5[17] = dHi;
  sec5[18] = dLo;
  sec5[19] = 8; // nbits for group ref
  v5.setUint32(31, 1, false); // NG = 1 group
  sec5[35] = 0; // refGroupWidth = 0
  sec5[36] = 0; // bitsGroupWidth = 0
  v5.setUint32(37, 4, false); // refGroupLen = 4
  sec5[41] = 0; // lenInc = 0
  v5.setUint32(42, 4, false); // trueLastGroupLen = 4
  sec5[46] = 0; // bitsScaledGroupLen = 0
  sec5[47] = 2; // spatial diff order 2
  sec5[48] = 2; // 2 octets per spatial diff descriptor

  const sec6 = new Uint8Array(6);
  new DataView(sec6.buffer).setUint32(0, 6, false);
  sec6[4] = 6;
  sec6[5] = 255;

  // Sec 7 payload: g1 (2B=1010), g2 (2B=1011), gMin (2B=1), groupRef (1B=0)
  const sec7 = new Uint8Array(5 + 7);
  const v7 = new DataView(sec7.buffer);
  v7.setUint32(0, 12, false);
  sec7[4] = 7;
  v7.setUint16(5, 1010, false);
  v7.setUint16(7, 1011, false);
  v7.setUint16(9, 1, false);
  sec7[11] = 0; // 1 group ref = 0

  const totalLen = 16 + sec1.length + sec3.length + sec4.length + sec5.length + sec6.length + sec7.length + 4;
  const msg = new Uint8Array(totalLen);
  msg.set([0x47, 0x52, 0x49, 0x42]);
  msg[6] = 0;
  msg[7] = 2;
  new DataView(msg.buffer).setUint32(12, totalLen, false);
  let off = 16;
  for (const s of [sec1, sec3, sec4, sec5, sec6, sec7]) {
    msg.set(s, off);
    off += s.length;
  }
  msg.set([0x37, 0x37, 0x37, 0x37], off);

  const out = decodeGribToWeatherRecords(msg, 'icon_complex.grib2');
  assert.equal(out.summary.modelsDetected[0], 'ICON');
  assert.equal(out.records.length, 4);
  assert.deepEqual(
    out.records.map((r) => r.pressureHpa),
    [1010, 1011, 1013, 1016]
  );
});

test('offshore routing (>150nm) completes passage while AABB-pruning obstacle polygons', () => {
  const csv = [
    'modelId,hourOffset,twd,tws,gusts,pressureHpa,waveHeightM,currentSetDeg,currentDriftKts',
    'ECMWF,0,260,16,19,1015,1.4,090,0.5',
    'ECMWF,24,250,18,22,1012,1.8,090,0.6',
  ].join('\n');
  const records = parseWeatherCsvOrJson(csv);
  // 200+ nm passage from Newport toward Bermuda direction with a mid-channel shoal polygon
  const shoal: ChartPolygon = {
    id: 'shoal',
    name: 'Offshore Shoal',
    kind: 'restricted',
    vertices: [
      { lat: 40.3, lon: -70.6 },
      { lat: 40.3, lon: -70.2 },
      { lat: 39.9, lon: -70.2 },
      { lat: 39.9, lon: -70.6 },
    ],
  };

  const start = { lat: 41.4, lon: -71.3 };
  const dest = { lat: 38.4, lon: -69.5 };
  const routes = calculateCandidateRoutesFromRecords({
    start,
    destination: dest,
    polar: TEST_POLAR,
    weatherRecords: records,
    avoidPolygons: [shoal],
    startHourOffset: 0,
  });

  assert.equal(routes.length, 1);
  assert.ok(routes[0].totalDistanceNm > 180);
  const last = routes[0].nodes[routes[0].nodes.length - 1];
  assert.ok(distanceNm({ lat: last.lat, lon: last.lon }, dest) < 1);
  for (const node of routes[0].nodes) {
    assert.equal(isPointInPolygon(node, shoal.vertices), false);
  }
});

test('top-K spatial sampling handles dense 600-point grid accurately and quickly', () => {
  const denseRecords = [];
  for (let latIdx = 0; latIdx < 20; latIdx++) {
    for (let lonIdx = 0; lonIdx < 30; lonIdx++) {
      const lat = 40 + latIdx * 0.25;
      const lon = -72 + lonIdx * 0.25;
      denseRecords.push({
        modelId: 'GFS' as const,
        hourOffset: 0,
        lat,
        lon,
        twd: 210 + (lonIdx % 5),
        tws: 12 + latIdx * 0.2,
        gusts: 15,
        pressureHpa: 1013,
        tempC: 15,
        precipitationMmHr: 0,
        cloudCoverPct: 20,
        waveHeightM: 1.0,
        waveDirDeg: 210,
        wavePeriodS: 6,
        currentSetDeg: 90,
        currentDriftKts: 0.3,
        sstC: 14,
      });
    }
  }

  const t0 = performance.now();
  let sample = null;
  for (let i = 0; i < 250; i++) {
    sample = sampleLoadedWeather(
      denseRecords,
      'GFS',
      { lat: 42.12 + (i % 10) * 0.05, lon: -69.12 },
      0
    );
  }
  const elapsedMs = performance.now() - t0;
  assert.ok(sample);
  assert.ok(sample.tws > 13 && sample.tws < 15);
  assert.ok(elapsedMs < 250, `Expected <250ms for 250 spatial samples, took ${elapsedMs.toFixed(1)}ms`);
});

class TestBitWriter {
  private readonly bytes: number[] = [];
  private cur = 0;
  private bitCount = 0;

  writeBit(b: number) {
    this.cur = (this.cur << 1) | (b & 1);
    this.bitCount++;
    if (this.bitCount === 8) {
      this.bytes.push(this.cur);
      this.cur = 0;
      this.bitCount = 0;
    }
  }

  writeBits(val: number, n: number) {
    for (let i = n - 1; i >= 0; i--) {
      const bit = Math.floor(val / Math.pow(2, i)) % 2;
      this.writeBit(bit);
    }
  }

  writeFS(m: number) {
    for (let i = 0; i < m; i++) this.writeBit(0);
    this.writeBit(1);
  }

  alignToByte() {
    while (this.bitCount !== 0) this.writeBit(0);
  }

  finish(): Uint8Array {
    this.alignToByte();
    return new Uint8Array(this.bytes);
  }
}

function forwardPreprocess(samples: number[], bitsPerSample: number, signed: boolean): number[] {
  const xMin = signed ? -Math.pow(2, bitsPerSample - 1) : 0;
  const xMax = signed ? Math.pow(2, bitsPerSample - 1) - 1 : Math.pow(2, bitsPerSample) - 1;
  const out = new Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    if (i === 0) {
      out[i] = samples[i];
      continue;
    }
    const prev = samples[i - 1];
    const diff = samples[i] - prev;
    const theta = Math.min(prev - xMin, xMax - prev);
    if (diff >= 0 && diff <= theta) out[i] = 2 * diff;
    else if (diff < 0 && -diff <= theta) out[i] = 2 * -diff - 1;
    else out[i] = theta + Math.abs(diff);
  }
  return out;
}

function encodeTestAecStream(opts: {
  samples: number[];
  bitsPerSample: number;
  blockSize: number;
  rsi: number;
  flags: number;
  modePerBlock?: Array<'split0' | 'split2' | 'se' | 'zero' | 'uncomp'>;
}): Uint8Array {
  const { samples, bitsPerSample, blockSize, rsi, flags } = opts;
  const isSigned = (flags & AEC_DATA_SIGNED) !== 0;
  const preprocess = (flags & AEC_DATA_PREPROCESS) !== 0;
  const padRsi = (flags & AEC_PAD_RSI) !== 0;
  const idLen = bitsPerSample <= 8 ? 3 : bitsPerSample <= 16 ? 4 : 5;
  const uncompId = Math.pow(2, idLen) - 1;
  const pow2N = Math.pow(2, bitsPerSample);

  const w = new TestBitWriter();
  const totalBlocks = Math.ceil(samples.length / blockSize);
  const padded = samples.slice();
  while (padded.length < totalBlocks * blockSize) padded.push(0);

  let b = 0;
  while (b < totalBlocks) {
    const start = b * blockSize;
    const rawBlock = padded.slice(start, start + blockSize);
    const isRef = preprocess && b % rsi === 0;
    const prevGlobal = start > 0 ? padded[start - 1] : 0;
    const seq = preprocess
      ? isRef
        ? forwardPreprocess(rawBlock, bitsPerSample, isSigned)
        : forwardPreprocess([prevGlobal, ...rawBlock], bitsPerSample, isSigned).slice(1)
      : rawBlock;

    const toUnsignedRef = (v: number) => (isSigned && v < 0 ? v + pow2N : v);
    const mode = opts.modePerBlock?.[b] ?? 'split2';

    if (mode === 'zero') {
      // Zero-block run (only emit run length 1 here for simplicity)
      w.writeBits(0, idLen);
      w.writeBit(0);
      if (isRef) w.writeBits(toUnsignedRef(rawBlock[0]), bitsPerSample);
      w.writeFS(0); // 1 zero block
      b += 1;
    } else if (mode === 'se') {
      w.writeBits(0, idLen);
      w.writeBit(1);
      if (isRef) w.writeBits(toUnsignedRef(rawBlock[0]), bitsPerSample);
      const deltas = isRef ? [0, ...seq.slice(1)] : seq;
      for (let p = 0; p < blockSize / 2; p++) {
        const d0 = deltas[p * 2];
        const d1 = deltas[p * 2 + 1];
        const sum = d0 + d1;
        const gamma = (sum * (sum + 1)) / 2 + d1;
        w.writeFS(gamma);
      }
      b += 1;
    } else if (mode === 'uncomp') {
      w.writeBits(uncompId, idLen);
      if (isRef) {
        w.writeBits(toUnsignedRef(rawBlock[0]), bitsPerSample);
        for (let i = 1; i < blockSize; i++) w.writeBits(seq[i], bitsPerSample);
      } else {
        for (let i = 0; i < blockSize; i++) w.writeBits(seq[i], bitsPerSample);
      }
      b += 1;
    } else {
      const k = mode === 'split0' ? 0 : 2;
      w.writeBits(k + 1, idLen);
      const startSlot = isRef ? 1 : 0;
      if (isRef) w.writeBits(toUnsignedRef(rawBlock[0]), bitsPerSample);
      const kPow = Math.pow(2, k);
      for (let i = startSlot; i < blockSize; i++) {
        w.writeFS(Math.floor(seq[i] / kPow));
      }
      if (k > 0) {
        for (let i = startSlot; i < blockSize; i++) {
          w.writeBits(seq[i] % kPow, k);
        }
      }
      b += 1;
    }

    if (padRsi && b % rsi === 0) {
      w.alignToByte();
    }
  }
  return w.finish();
}

function buildGrib2CcsdsMessage(opts: {
  centerId: number;
  discipline: number;
  category: number;
  param: number;
  hourOffset: number;
  ni: number;
  nj: number;
  la1: number;
  lo1: number;
  di: number;
  dj: number;
  bitsPerSample: number;
  blockSize: number;
  rsi: number;
  flags: number;
  refR: number;
  decimalD: number;
  binaryE?: number;
  rawInts: number[];
  modePerBlock?: Array<'split0' | 'split2' | 'se' | 'zero' | 'uncomp'>;
}): Uint8Array {
  const sec1 = new Uint8Array(21);
  new DataView(sec1.buffer).setUint32(0, 21, false);
  sec1[4] = 1;
  new DataView(sec1.buffer).setUint16(5, opts.centerId, false);
  new DataView(sec1.buffer).setUint16(12, 2026, false);
  sec1[14] = 12;
  sec1[15] = 7;
  sec1[16] = 6;

  const sec3 = new Uint8Array(72);
  const v3 = new DataView(sec3.buffer);
  v3.setUint32(0, 72, false);
  sec3[4] = 3;
  v3.setUint32(6, opts.ni * opts.nj, false);
  v3.setUint32(30, opts.ni, false);
  v3.setUint32(34, opts.nj, false);
  const encCoord = (deg: number) => {
    const mag = Math.round(Math.abs(deg) * 1_000_000);
    return deg < 0 ? (0x80000000 | mag) >>> 0 : mag >>> 0;
  };
  v3.setUint32(46, encCoord(opts.la1), false);
  v3.setUint32(50, encCoord(opts.lo1), false);
  v3.setUint32(55, encCoord(opts.la1 - (opts.nj - 1) * opts.dj), false);
  v3.setUint32(59, encCoord(opts.lo1 + (opts.ni - 1) * opts.di), false);
  v3.setUint32(63, Math.round(opts.di * 1_000_000), false);
  v3.setUint32(67, Math.round(opts.dj * 1_000_000), false);

  const sec4 = new Uint8Array(34);
  const v4 = new DataView(sec4.buffer);
  v4.setUint32(0, 34, false);
  sec4[4] = 4;
  sec4[9] = opts.category;
  sec4[10] = opts.param;
  sec4[17] = 1;
  v4.setInt32(18, opts.hourOffset, false);
  sec4[22] = 103;
  v4.setInt32(24, 10, false);

  const sec5 = new Uint8Array(25);
  const v5 = new DataView(sec5.buffer);
  v5.setUint32(0, 25, false);
  sec5[4] = 5;
  v5.setUint32(5, opts.rawInts.length, false);
  v5.setUint16(9, 42, false); // Template 5.42 CCSDS/AEC
  v5.setFloat32(11, opts.refR, false);
  const [eHi, eLo] = encodeSignMag16(opts.binaryE ?? 0);
  sec5[15] = eHi;
  sec5[16] = eLo;
  const [dHi, dLo] = encodeSignMag16(opts.decimalD);
  sec5[17] = dHi;
  sec5[18] = dLo;
  sec5[19] = opts.bitsPerSample;
  sec5[20] = 0;
  sec5[21] = opts.flags;
  sec5[22] = opts.blockSize;
  v5.setUint16(23, opts.rsi, false);

  const sec6 = new Uint8Array(6);
  new DataView(sec6.buffer).setUint32(0, 6, false);
  sec6[4] = 6;
  sec6[5] = 255;

  const aecPayload = encodeTestAecStream({
    samples: opts.rawInts,
    bitsPerSample: opts.bitsPerSample,
    blockSize: opts.blockSize,
    rsi: opts.rsi,
    flags: opts.flags,
    modePerBlock: opts.modePerBlock,
  });

  const sec7 = new Uint8Array(5 + aecPayload.length);
  new DataView(sec7.buffer).setUint32(0, sec7.length, false);
  sec7[4] = 7;
  sec7.set(aecPayload, 5);

  const totalLen =
    16 + sec1.length + sec3.length + sec4.length + sec5.length + sec6.length + sec7.length + 4;
  const msg = new Uint8Array(totalLen);
  msg.set([0x47, 0x52, 0x49, 0x42]);
  msg[6] = opts.discipline;
  msg[7] = 2;
  new DataView(msg.buffer).setUint32(12, totalLen, false);
  let off = 16;
  for (const s of [sec1, sec3, sec4, sec5, sec6, sec7]) {
    msg.set(s, off);
    off += s.length;
  }
  msg.set([0x37, 0x37, 0x37, 0x37], off);
  return msg;
}

test('CCSDS/AEC decoder handles Split-Sample, Second-Extension, Zero-Block, Uncompressed, and Signed 24-bit', () => {
  // 20 samples across 3 blocks of J=8 (tests Split, SE, Zero-block, plus non-multiple length 20)
  const samples = [
    100, 102, 101, 103, 104, 102, 101, 105, // block 0 (ref + split2)
    105, 106, 106, 105, 105, 105, 106, 106, // block 1 (second extension)
    106, 106, 106, 106, // block 2 (zero block repeating prevSample=106)
  ];
  const flags = AEC_DATA_MSB | AEC_DATA_PREPROCESS | AEC_PAD_RSI;
  const payload = encodeTestAecStream({
    samples,
    bitsPerSample: 16,
    blockSize: 8,
    rsi: 2,
    flags,
    modePerBlock: ['split2', 'se', 'zero'],
  });
  const decoded = decodeCcsdsAecGrid({
    payload,
    numSamples: samples.length,
    bitsPerSample: 16,
    blockSize: 8,
    rsi: 2,
    flags,
  });
  assert.deepEqual(Array.from(decoded), samples);

  // Test signed 24-bit with Uncompressed fallback
  const signedSamples = [-50000, -49980, -50010, -49990, 120000, 119995, 120005, 120000];
  const signedFlags = AEC_DATA_SIGNED | AEC_DATA_3BYTE | AEC_DATA_MSB | AEC_DATA_PREPROCESS;
  const signedPayload = encodeTestAecStream({
    samples: signedSamples,
    bitsPerSample: 24,
    blockSize: 8,
    rsi: 128,
    flags: signedFlags,
    modePerBlock: ['uncomp'],
  });
  const signedDecoded = decodeCcsdsAecGrid({
    payload: signedPayload,
    numSamples: signedSamples.length,
    bitsPerSample: 24,
    blockSize: 8,
    rsi: 128,
    flags: signedFlags,
  });
  assert.deepEqual(Array.from(signedDecoded), signedSamples);
});

test('decodes GRIB2 Template 5.42 (CCSDS) for WIND, GUST, PRMSL, TMP, PRATE, TCDC without warnings', () => {
  // 4x2 = 8 grid points matching the exact parameter set reported by the user
  const ni = 4;
  const nj = 2;
  const flags = AEC_DATA_3BYTE | AEC_DATA_MSB | AEC_DATA_PREPROCESS;
  const msgs = [
    // WIND (cat 2, param 1) -> ~10 m/s (~19.4 kt)
    buildGrib2CcsdsMessage({
      centerId: 98,
      discipline: 0,
      category: 2,
      param: 1,
      hourOffset: 6,
      ni,
      nj,
      la1: 58.0,
      lo1: 11.0,
      di: 0.25,
      dj: 0.25,
      bitsPerSample: 12,
      blockSize: 8,
      rsi: 128,
      flags,
      refR: 0,
      decimalD: 1,
      rawInts: [100, 102, 104, 105, 103, 101, 100, 99],
      modePerBlock: ['split2'],
    }),
    // GUST (cat 2, param 22) -> ~14 m/s (~27.2 kt)
    buildGrib2CcsdsMessage({
      centerId: 98,
      discipline: 0,
      category: 2,
      param: 22,
      hourOffset: 6,
      ni,
      nj,
      la1: 58.0,
      lo1: 11.0,
      di: 0.25,
      dj: 0.25,
      bitsPerSample: 12,
      blockSize: 8,
      rsi: 128,
      flags,
      refR: 0,
      decimalD: 1,
      rawInts: [140, 142, 144, 145, 143, 141, 140, 139],
      modePerBlock: ['split2'],
    }),
    // PRMSL (cat 3, param 1) -> 1012.5 hPa (101250 Pa)
    buildGrib2CcsdsMessage({
      centerId: 98,
      discipline: 0,
      category: 3,
      param: 1,
      hourOffset: 6,
      ni,
      nj,
      la1: 58.0,
      lo1: 11.0,
      di: 0.25,
      dj: 0.25,
      bitsPerSample: 16,
      blockSize: 8,
      rsi: 128,
      flags,
      refR: 100000,
      decimalD: 0,
      rawInts: [1250, 1250, 1250, 1250, 1250, 1250, 1250, 1250],
      modePerBlock: ['zero'],
    }),
    // TMP (cat 0, param 0) -> 288.15 K = 15.0 C
    buildGrib2CcsdsMessage({
      centerId: 98,
      discipline: 0,
      category: 0,
      param: 0,
      hourOffset: 6,
      ni,
      nj,
      la1: 58.0,
      lo1: 11.0,
      di: 0.25,
      dj: 0.25,
      bitsPerSample: 16,
      blockSize: 8,
      rsi: 128,
      flags,
      refR: 28815,
      decimalD: 2,
      rawInts: [0, 10, 20, 30, 40, 50, 60, 70],
      modePerBlock: ['se'],
    }),
    // PRATE (cat 1, param 7) -> 0.0005 kg/m^2/s = 1.8 mm/hr
    buildGrib2CcsdsMessage({
      centerId: 98,
      discipline: 0,
      category: 1,
      param: 7,
      hourOffset: 6,
      ni,
      nj,
      la1: 58.0,
      lo1: 11.0,
      di: 0.25,
      dj: 0.25,
      bitsPerSample: 12,
      blockSize: 8,
      rsi: 128,
      flags,
      refR: 5,
      decimalD: 4,
      rawInts: [0, 0, 0, 0, 0, 0, 0, 0],
      modePerBlock: ['zero'],
    }),
    // TCDC (cat 6, param 1) -> 65%
    buildGrib2CcsdsMessage({
      centerId: 98,
      discipline: 0,
      category: 6,
      param: 1,
      hourOffset: 6,
      ni,
      nj,
      la1: 58.0,
      lo1: 11.0,
      di: 0.25,
      dj: 0.25,
      bitsPerSample: 8,
      blockSize: 8,
      rsi: 128,
      flags,
      refR: 65,
      decimalD: 0,
      rawInts: [0, 0, 0, 0, 0, 0, 0, 0],
      modePerBlock: ['zero'],
    }),
  ];

  const totalLen = msgs.reduce((a, m) => a + m.length, 0);
  const combined = new Uint8Array(totalLen);
  let off = 0;
  for (const m of msgs) {
    combined.set(m, off);
    off += m.length;
  }

  const out = decodeGribToWeatherRecords(combined, 'ccsds_test.grib2');
  assert.equal(out.summary.warnings.length, 0);
  assert.equal(out.summary.decodedFieldCount, 6);
  assert.deepEqual(
    out.summary.variables.sort(),
    ['GUST', 'PRATE', 'PRMSL', 'TCDC', 'TMP', 'WIND']
  );
  assert.equal(out.records.length, 8);
  assert.ok(Math.abs(out.records[0].tws - 19.4) < 0.2);
  assert.ok(Math.abs(out.records[0].gusts - 27.2) < 0.2);
  assert.ok(Math.abs(out.records[0].pressureHpa - 1012.5) < 0.1);
  assert.ok(Math.abs(out.records[0].tempC - 15.0) < 0.1);
  assert.ok(Math.abs(out.records[0].precipitationMmHr - 1.8) < 0.1);
  assert.equal(out.records[0].cloudCoverPct, 65);
});

function buildTestKapChart(): Uint8Array {
  const header = [
    'VER/2.0',
    'BSB/NA=Stockholm Outer,NU=1,RA=4,4,DU=254',
    'KNP/SC=50000,GD=WGS 84,PR=MERCATOR',
    'IFM/4',
    'RGB/1,12,45,98',
    'RGB/2,240,210,130',
    'REF/1,0,0,59.40,18.70',
    'REF/2,4,0,59.40,18.90',
    'REF/3,4,4,59.30,18.90',
    'PLY/1,59.40,18.70',
    'PLY/2,59.30,18.90',
    '',
  ].join('\r\n');

  const headerBytes = Array.from(header, (c) => c.charCodeAt(0));
  // 0x1A 0x00 sentinel + 4 bpp depth byte (shift = 3, multMask = 0x07)
  // Row 1: 4 pixels of color 1 => colorIdx=1 -> (1<<3) | (4-1) = 0x08 | 0x03 = 0x0B
  // Row 2: 2 pixels of color 1 (0x09), 2 pixels of color 2 ((2<<3)|1 = 0x11)
  // Row 3: 4 pixels of color 2 ((2<<3)|3 = 0x13)
  // Row 4: 4 pixels of color 1 (0x0B)
  const payload = [
    0x1a, 0x00, 0x04,
    0x01, 0x0b, 0x00,
    0x02, 0x09, 0x11, 0x00,
    0x03, 0x13, 0x00,
    0x04, 0x0b, 0x00,
  ];
  return new Uint8Array([...headerBytes, ...payload]);
}

function buildTestZip(entries: Array<{ name: string; data: Uint8Array; deflate?: boolean }>): Uint8Array {
  const localParts: number[] = [];
  const cdParts: number[] = [];
  const encoder = new TextEncoder();

  for (const e of entries) {
    const nameBytes = encoder.encode(e.name);
    const comp = e.deflate ? new Uint8Array(deflateRawSync(e.data)) : e.data;
    const method = e.deflate ? 8 : 0;
    const localOff = localParts.length;

    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, method, true);
    lv.setUint32(18, comp.length, true);
    lv.setUint32(22, e.data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lfh.set(nameBytes, 30);
    localParts.push(...lfh, ...comp);

    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, method, true);
    cv.setUint32(20, comp.length, true);
    cv.setUint32(24, e.data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, localOff, true);
    cdh.set(nameBytes, 46);
    cdParts.push(...cdh);
  }

  const cdOff = localParts.length;
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdParts.length, true);
  ev.setUint32(16, cdOff, true);

  return new Uint8Array([...localParts, ...cdParts, ...eocd]);
}

test('decodes BSB/KAP binary raster chart with RLE scanlines and REF affine bounds', () => {
  const kapBytes = buildTestKapChart();
  const parsed = parseKapChart(kapBytes, 'stockholm.kap');
  assert.equal(parsed.name, 'Stockholm Outer');
  assert.equal(parsed.width, 4);
  assert.equal(parsed.height, 4);
  assert.ok(Math.abs(parsed.bounds.north - 59.4) < 1e-4);
  assert.ok(Math.abs(parsed.bounds.south - 59.3) < 1e-4);
  assert.ok(Math.abs(parsed.bounds.west - 18.7) < 1e-4);
  assert.ok(Math.abs(parsed.bounds.east - 18.9) < 1e-4);

  // Pixel (0,0) = RGB/1 = (12, 45, 98, 255)
  assert.deepEqual(Array.from(parsed.rgba.slice(0, 4)), [12, 45, 98, 255]);
  // Row 2 col 2 (idx 6) = RGB/2 = (240, 210, 130, 255)
  assert.deepEqual(Array.from(parsed.rgba.slice(6 * 4, 6 * 4 + 4)), [240, 210, 130, 255]);
});

test('parses JPR, Touratech/MapCal CAL, and OziExplorer MAP calibrations', () => {
  const jpr = [
    'nm=sandhamn.png',
    'pr=mercator',
    'dm=WGS84',
    'rp1=59.35,18.80,0,0',
    'rp2=59.25,19.00,1000,1000',
  ].join('\n');
  const parsedJpr = parseJprCalibration(jpr, 'sandhamn.jpr');
  assert.equal(parsedJpr.imageFilename, 'sandhamn.png');
  assert.ok(Math.abs(parsedJpr.bounds.north - 59.35) < 1e-4);
  assert.ok(Math.abs(parsedJpr.bounds.east - 19.0) < 1e-4);

  const calTqv = [
    'name = 10 = Sandhamn Cal',
    'fname = 10 = sandhamn_chart.png',
    'c1_x = 7 = 0',
    'c1_y = 7 = 0',
    'c1_lat = 7 = 59.35',
    'c1_lon = 7 = 18.80',
    'c2_x = 7 = 800',
    'c2_y = 7 = 0',
    'c2_lat = 7 = 59.35',
    'c2_lon = 7 = 19.00',
    'c3_x = 7 = 800',
    'c3_y = 7 = 600',
    'c3_lat = 7 = 59.25',
    'c3_lon = 7 = 19.00',
  ].join('\n');
  const parsedCal = parseCalCalibration(calTqv, 'sandhamn.cal');
  assert.equal(parsedCal.name, 'Sandhamn Cal');
  assert.equal(parsedCal.imageFilename, 'sandhamn_chart.png');
  assert.ok(Math.abs(parsedCal.bounds.south - 59.25) < 1e-4);
  assert.ok(Math.abs(parsedCal.bounds.west - 18.8) < 1e-4);

  const ozi = [
    'OziExplorer Map Data File Version 2.2',
    'Kanholm Chart',
    'kanholm.png',
    'Point01,xy, 0, 0,in, deg, 59, 21.0,N, 18, 48.0,E',
    'Point02,xy, 1000, 1000,in, deg, 59, 15.0,N, 19, 0.0,E',
  ].join('\n');
  const parsedOzi = parseOziMapCalibration(ozi, 'kanholm.map');
  assert.equal(parsedOzi.imageFilename, 'kanholm.png');
  assert.ok(Math.abs(parsedOzi.bounds.north - 59.35) < 1e-4);
  assert.ok(Math.abs(parsedOzi.bounds.east - 19.0) < 1e-4);
});

test('extracts KMZ archive with GroundOverlay raster and Placemarks, plus pairs two-step CAL+PNG and flags WCI', async () => {
  const pngSig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const docKml = `<?xml version="1.0" encoding="UTF-8"?>
  <kml xmlns="http://www.opengis.net/kml/2.2">
    <Document>
      <GroundOverlay>
        <name>Korsö Special</name>
        <Icon><href>files/korso.png</href></Icon>
        <LatLonBox>
          <north>59.30</north>
          <south>59.26</south>
          <east>18.96</east>
          <west>18.90</west>
          <rotation>5</rotation>
        </LatLonBox>
      </GroundOverlay>
      <Placemark>
        <name>Sandhamn Buoy</name>
        <Point><coordinates>18.92,59.28,0</coordinates></Point>
      </Placemark>
    </Document>
  </kml>`;

  const kmzBytes = buildTestZip([
    { name: 'doc.kml', data: new TextEncoder().encode(docKml), deflate: true },
    { name: 'files/korso.png', data: pngSig, deflate: false },
  ]);

  const kmzParsed = await parseKmzArchive(kmzBytes, 'korso.kmz');
  assert.equal(kmzParsed.overlays.length, 1);
  assert.equal(kmzParsed.overlays[0].name, 'Korsö Special');
  assert.equal(kmzParsed.overlays[0].rotationDeg, 5);
  assert.equal(kmzParsed.waypoints.length, 1);
  assert.equal(kmzParsed.waypoints[0].name, 'Sandhamn Buoy');

  // Step 1: upload .cal first -> pending calibration
  const calText = 'fname = 10 = arch.png\nnord = 6 = 59.5\nsued = 6 = 59.4\nost = 6 = 19.0\nwest = 6 = 18.8\n';
  const step1 = await processSpatialImportBatch([
    { name: 'arch.cal', bytes: new TextEncoder().encode(calText) },
  ]);
  assert.equal(step1.rasterCharts.length, 0);
  assert.equal(step1.pendingCalibrations.length, 1);

  // Step 2: upload matching .png -> pairs automatically into PNG+CAL raster layer
  const step2 = await processSpatialImportBatch(
    [{ name: 'arch.png', bytes: pngSig }],
    step1.pendingCalibrations,
    step1.pendingImages
  );
  assert.equal(step2.rasterCharts.length, 1);
  assert.equal(step2.rasterCharts[0].format, 'PNG+CAL');
  assert.equal(step2.pendingCalibrations.length, 0);

  // WCI file produces informative guidance instead of crashing
  const wciOut = await processSpatialImportBatch([
    { name: 'seaclear.wci', bytes: new Uint8Array([0x57, 0x43, 0x49, 0x00, 0x01, 0x02]) },
  ]);
  assert.equal(wciOut.rasterCharts.length, 0);
  assert.ok(wciOut.notes.some((n) => n.includes('.wci')));
});
