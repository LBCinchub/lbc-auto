// Extended AI Scanner readings: battery/charging, temperatures, valves and
// oxygen sensors / fuel trims.
//
// Every reading here goes through the same validation as the existing live
// data (see validateLiveData.js): plausible ranges, and adapter error text
// or garbled frames are rejected, never shown as a value. A reading the
// vehicle does not support is shown as "not supported" — never invented.
//
// Two readings have no standard Mode 01 PID, so they can never be read
// from a standard OBD-II adapter and are always reported as not supported:
// transmission fluid temperature and variable valve timing angle. They are
// listed explicitly below (NO_STANDARD_PID_READINGS) so the UI can say so

//
// Battery health is never given as a percentage. The assessment below is
// only a plain-language reading of the measured control-module voltage
// (PID 0142), with the engine state taken from RPM when it is available.
// Cranking voltage is only assessed when a cranking reading was actually
// captured; OBD-II has no standard PID for it.

import { isAdapterErrorResponse, isValidObdFrame, validateLiveValue } from './validateLiveData.js';

export const NOT_SUPPORTED = 'not supported';

// Mode 01 PIDs added by this change. They use the same entry shape as
// LIVE_PIDS in pids.js so the live-data poller can use them directly.
// Formulas take the data bytes as separate arguments, as in pids.js.
export const EXTENDED_PIDS = [
  {
    pid: '0108',
    key: 'stft_b2',
    name: 'Short Term Fuel Trim Bank 2',
    unit: '%',
    min: -100,
    max: 100,
    formula: (a) => +(((a - 128) * 100) / 128).toFixed(1),
  },
  {
    pid: '0109',
    key: 'ltft_b2',
    name: 'Long Term Fuel Trim Bank 2',
    unit: '%',
    min: -100,
    max: 100,
    formula: (a) => +(((a - 128) * 100) / 128).toFixed(1),
  },
  {
    pid: '0116',
    key: 'o2_b2s1',
    name: 'Oxygen Sensor Bank 2 Sensor 1',
    unit: 'V',
    min: 0,
    max: 1.275,
    warn: 0.9,
    crit: 1.1,
    formula: (a) => +(a * 0.005).toFixed(3),
  },
  {
    pid: '0117',
    key: 'o2_b2s2',
    name: 'Oxygen Sensor Bank 2 Sensor 2',
    unit: 'V',
    min: 0,
    max: 1.275,
    warn: 0.9,
    crit: 1.1,
    formula: (a) => +(a * 0.005).toFixed(3),
  },
  {
    pid: '012C',
    key: 'egr_commanded',
    name: 'EGR Commanded',
    unit: '%',
    min: 0,
    max: 100,
    formula: (a) => Math.round((a * 100) / 255),
  },
  {
    pid: '012D',
    key: 'egr_error',
    name: 'EGR Error',
    unit: '%',
    min: -100,
    max: 100,
    warn: 30,
    crit: 50,
    warnLow: -30,
    critLow: -50,
    formula: (a) => +(((a * 100) / 127.5) - 100).toFixed(1),
  },
  {
    pid: '012E',
    key: 'evap_purge',
    name: 'EVAP Purge',
    unit: '%',
    min: 0,
    max: 100,
    formula: (a) => Math.round((a * 100) / 255),
  },
  {
    pid: '015C',
    key: 'oil_temp',
    name: 'Engine Oil Temperature',
    unit: '°C',
    min: -40,
    max: 180,
    warn: 140,
    crit: 160,
    formula: (a) => a - 40,
  },
];

// Readings with no standard Mode 01 PID. `pid` is null on purpose: there is
// no OBD-II command that can return them on a standard adapter.
export const NO_STANDARD_PID_READINGS = [
  {
    pid: null,
    key: 'transmission_temp',
    name: 'Transmission Fluid Temperature',
    unit: '°C',
    note: 'No standard Mode 01 PID reports transmission fluid temperature; it is manufacturer-specific, so this scanner does not guess a value.',
  },
  {
    pid: null,
    key: 'vvt',
    name: 'Variable Valve Timing',
    unit: '°',
    note: 'No standard Mode 01 PID reports variable valve timing angle; it is manufacturer-specific, so this scanner does not guess a value.',
  },
];

// A reading as stored by LiveDataMode is a plain number; validated live
// data stores { value, raw, pid }. Accept both shapes.
export function getReading(readings, key) {
  if (!readings) return null;
  const entry = readings[key];
  if (entry == null) return null;
  if (typeof entry === 'object') return entry.value ?? null;
  return entry;
}

export function formatReading(value, unit) {
  if (value == null || Number.isNaN(value)) return NOT_SUPPORTED;
  return unit ? `${value} ${unit}` : `${value}`;
}

// Same validation as the existing readings: adapter error text and garbled
// frames are rejected, then the plausible range from validateLiveData.js
// (extended there for the new PIDs) is applied.
export function validateExtendedValue(key, value, rawText, supportedPids) {
  if (typeof rawText === 'string' && rawText.trim() !== '') {
    if (isAdapterErrorResponse(rawText)) {
      return { valid: false, reason: `Adapter error for ${key}: ${rawText.trim()}` };
    }
    if (!isValidObdFrame(rawText)) {
      return { valid: false, reason: `Garbled frame for ${key}: ${rawText.trim()}` };
    }
  }
  return validateLiveValue(key, value, supportedPids);
}

// --- Battery and charging system -----------------------------------------
//
// Only the measured voltage is used. No health percentage is ever produced:
// a percentage would be invented, not measured. State of charge is given
// only as a plain-language reading of the resting voltage, and only when
// the engine is not running; it is labelled as an estimate from voltage.

export function assessBattery({ battery, rpm, crankingVoltage } = {}) {
  const voltage = getReading({ battery }, 'battery');
  if (voltage == null || Number.isNaN(voltage)) {
    return {
      status: NOT_SUPPORTED,
      summary: 'Battery voltage is not supported by this vehicle.',
      detail: 'No battery voltage reading was returned, so no battery or charging assessment can be made.',
      part: null,
      recommendation: null,
      cranking: 'Cranking voltage was not captured, so no cranking assessment is made.',
    };
  }
  const engineRunning = rpm != null && rpm > 0;
  let status = 'ok';
  let summary;
  let detail;
  let part = null;
  let recommendation = null;
  if (engineRunning) {
    if (voltage >= 13.5 && voltage <= 14.8) {
      summary = `Charging voltage ${voltage} V looks normal with the engine running.`;
      detail = 'The charging system is holding voltage in the normal 13.5-14.8 V range.';
    } else if (voltage < 13.5) {
      status = 'attention';
      part = 'Alternator';
      summary = `Charging voltage is low at ${voltage} V with the engine running.`;
      detail = 'The alternator may not be charging the battery properly. Have the alternator and charging system checked.';
      recommendation = 'Have the alternator and charging system checked.';
    } else {
      status = 'attention';
      part = 'Alternator';
      summary = `Charging voltage is high at ${voltage} V with the engine running.`;
      detail = 'The charging system may be overcharging. Have the alternator and voltage regulator checked.';
      recommendation = 'Have the alternator and voltage regulator checked.';
    }
  } else if (voltage >= 12.6) {
    summary = `Battery voltage ${voltage} V with the engine off looks well charged.`;
    detail = 'Resting voltage is in the well-charged range. This is an estimate from resting voltage only, not a measured state of charge.';
  } else if (voltage >= 12.4) {
    summary = `Battery voltage ${voltage} V with the engine off is partly discharged.`;
    detail = 'Resting voltage suggests the battery is partly discharged. Charge the battery and retest. This is an estimate from resting voltage only, not a measured state of charge.';
  } else if (voltage >= 12.0) {
    status = 'attention';
    part = 'Battery';
    summary = `Battery voltage is low at ${voltage} V with the engine off.`;
    detail = 'Resting voltage is low. Charge the battery and have it load-tested; it may need replacing.';
    recommendation = 'Charge the battery and have it load-tested; it may need replacing.';
  } else {
    status = 'attention';
    part = 'Battery';
    summary = `Battery voltage is very low at ${voltage} V with the engine off.`;
    detail = 'The battery is discharged. Have it load-tested; it likely needs replacing.';
    recommendation = 'Have the battery load-tested; it likely needs replacing.';
  }
  let cranking;
  if (crankingVoltage == null || Number.isNaN(crankingVoltage)) {
    cranking = 'Cranking voltage was not captured, so no cranking assessment is made.';
  } else if (crankingVoltage < 9.6) {
    if (status === 'ok') status = 'attention';
    if (!part) part = 'Battery';
    cranking = `Voltage dropped to ${crankingVoltage} V while cranking, which is low. The battery is weak under load and may need replacing.`;
  } else {
    cranking = `Voltage held at ${crankingVoltage} V while cranking, which is acceptable.`;
  }
  return { status, summary, detail, part, recommendation, cranking };
}

// --- Temperatures ----------------------------------------------------------

export function assessTemperatures(readings = {}) {
  const coolant = getReading(readings, 'coolant');
  const intake = getReading(readings, 'intake_temp');
  const oil = getReading(readings, 'oil_temp');
  const result = [];
  result.push({
    key: 'coolant',
    label: 'Coolant temperature',
    value: coolant,
    unit: '°C',
    status: coolant == null ? NOT_SUPPORTED : coolant > 120 ? 'attention' : coolant >= 110 ? 'attention' : 'ok',
    note: coolant == null ? 'Not supported by this vehicle.' : coolant > 120 ? 'Coolant temperature is very high. Have the cooling system checked.' : coolant >= 110 ? 'Coolant temperature is running hot. Have the cooling system checked.' : 'Coolant temperature is in the normal range.',
  });
  result.push({
    key: 'intake_temp',
    label: 'Intake air temperature',
    value: intake,
    unit: '°C',
    status: intake == null ? NOT_SUPPORTED : intake > 70 ? 'attention' : 'ok',
    note: intake == null ? 'Not supported by this vehicle.' : intake > 70 ? 'Intake air temperature is high.' : 'Intake air temperature is in the normal range.',
  });
  result.push({
    key: 'oil_temp',
    label: 'Engine oil temperature',
    value: oil,
    unit: '°C',
    status: oil == null ? NOT_SUPPORTED : oil > 160 ? 'attention' : oil >= 140 ? 'attention' : 'ok',
    note: oil == null ? 'Not supported by this vehicle.' : oil > 160 ? 'Engine oil temperature is very high. Have the engine oil and cooling checked.' : oil >= 140 ? 'Engine oil temperature is running hot.' : 'Engine oil temperature is in the normal range.',
  });
  result.push({
    key: 'transmission_temp',
    label: 'Transmission fluid temperature',
    value: null,
    unit: '°C',
    status: NOT_SUPPORTED,
    note: NO_STANDARD_PID_READINGS[0].note,
  });
  return result;
}

// --- Valves ----------------------------------------------------------------

export function assessValves(readings = {}) {
  const egrCommanded = getReading(readings, 'egr_commanded');
  const egrError = getReading(readings, 'egr_error');
  const evapPurge = getReading(readings, 'evap_purge');
  return [
    {
      key: 'egr_commanded',
      label: 'EGR valve — commanded',
      value: egrCommanded,
      unit: '%',
      status: egrCommanded == null ? NOT_SUPPORTED : 'ok',
      note: egrCommanded == null ? 'Not supported by this vehicle.' : 'This is the commanded EGR opening, not a measured valve position.',
    },
    {
      key: 'egr_error',
      label: 'EGR valve — error',
      value: egrError,
      unit: '%',
      status: egrError == null ? NOT_SUPPORTED : Math.abs(egrError) > 30 ? 'attention' : 'ok',
      note: egrError == null ? 'Not supported by this vehicle.' : Math.abs(egrError) > 30 ? `EGR error is ${egrError}%. The EGR valve is not following its command. Have the EGR valve checked.` : 'EGR error is within the normal range.',
    },
    {
      key: 'evap_purge',
      label: 'EVAP purge valve — commanded',
      value: evapPurge,
      unit: '%',
      status: evapPurge == null ? NOT_SUPPORTED : 'ok',
      note: evapPurge == null ? 'Not supported by this vehicle.' : 'This is the commanded purge opening. 0% at idle is normal and is not on its own a fault.',
    },
    {
      key: 'vvt',
      label: 'Variable valve timing',
      value: null,
      unit: '°',
      status: NOT_SUPPORTED,
      note: NO_STANDARD_PID_READINGS[1].note,
    },
  ];
}

// --- Oxygen sensors and fuel trims ----------------------------------------

export function assessOxygenSensors(readings = {}) {
  const sensorKeys = ['o2_b1s1', 'o2_b1s2', 'o2_b2s1', 'o2_b2s2'];
  const sensors = sensorKeys.map((key) => {
    const value = getReading(readings, key);
    let status = NOT_SUPPORTED;
    let note = 'Not supported by this vehicle.';
    if (value != null) {
      if (value < 0.1 || value > 0.9) {
        status = 'attention';
        note = `Sensor voltage ${value} V is outside the normal 0.1-0.9 V range. The oxygen sensor may need replacing.`;
      } else if (value >= 0.44 && value <= 0.46) {
        status = 'attention';
        note = `Sensor voltage is sitting near 0.45 V in a single reading. It may be stuck; a longer look at the sensor switching is needed before calling it faulty.`;
      } else {
        status = 'ok';
        note = 'Sensor voltage is in the normal 0.1-0.9 V range. Switching cannot be confirmed from a single reading.';
      }
    }
    return { key, value, unit: 'V', status, note };
  });
  const trimKeys = ['stft_b1', 'ltft_b1', 'stft_b2', 'ltft_b2'];
  const trims = trimKeys.map((key) => ({ key, value: getReading(readings, key) }));
  const worstTrim = trims.reduce((worst, trim) => {
    if (trim.value == null) return worst;
    return Math.abs(trim.value) > Math.abs(worst?.value ?? 0) ? trim : worst;
  }, null);
  let fuelTrimNote;
  let fuelTrimStatus = 'ok';
  if (!worstTrim) {
    fuelTrimNote = 'Fuel trims are not supported by this vehicle.';
    fuelTrimStatus = NOT_SUPPORTED;
  } else if (Math.abs(worstTrim.value) > 25) {
    fuelTrimStatus = 'attention';
    fuelTrimNote = `Fuel trim ${worstTrim.key} is ${worstTrim.value}%, beyond the normal range. The engine is compensating heavily, which points to a fuelling or air problem — often an oxygen sensor.`;
  } else if (Math.abs(worstTrim.value) > 10) {
    fuelTrimNote = `Fuel trim ${worstTrim.key} is ${worstTrim.value}%. The engine is compensating more than usual; keep an eye on it.`;
  } else {
    fuelTrimNote = `Fuel trims are within the normal range (largest is ${worstTrim.key} at ${worstTrim.value}%).`;
  }
  return { sensors, trims, fuelTrimNote, fuelTrimStatus };
}

// --- Parts that likely need replacing -------------------------------------
//
// A part is only named when a real, validated reading backs it. Each
// recommendation names the part plainly and states the reading behind it.

export function buildPartRecommendations(readings = {}) {
  const recommendations = [];
  const battery = getReading(readings, 'battery');
  const rpm = getReading(readings, 'rpm');
  const coolant = getReading(readings, 'coolant');
  const oil = getReading(readings, 'oil_temp');
  const egrError = getReading(readings, 'egr_error');
  if (battery != null) {
    const engineRunning = rpm != null && rpm > 0;
    if (engineRunning && battery < 13.5) {
      recommendations.push({
        part: 'Alternator',
        recommendation: 'Have the alternator and charging system checked — it may need replacing.',
        reading: `Charging voltage ${battery} V with the engine running`,
        severity: 'attention',
      });
    } else if (engineRunning && battery > 14.8) {
      recommendations.push({
        part: 'Alternator',
        recommendation: 'Have the alternator and voltage regulator checked — the charging system may be overcharging.',
        reading: `Charging voltage ${battery} V with the engine running`,
        severity: 'attention',
      });
    } else if (!engineRunning && battery < 12.0) {
      recommendations.push({
        part: 'Battery',
        recommendation: 'Have the battery load-tested — it likely needs replacing.',
        reading: `Battery voltage ${battery} V with the engine off`,
        severity: 'attention',
      });
    }
  }
  if (coolant != null && coolant > 120) {
    recommendations.push({
      part: 'Thermostat',
      recommendation: 'Have the thermostat and cooling system checked — the engine is overheating.',
      reading: `Coolant temperature ${coolant} °C`,
      severity: 'attention',
    });
  }
  if (oil != null && oil > 160) {
    recommendations.push({
      part: 'Engine oil',
      recommendation: 'Have the engine oil and oil cooling checked — oil temperature is very high.',
      reading: `Engine oil temperature ${oil} °C`,
      severity: 'attention',
    });
  }
  if (egrError != null && Math.abs(egrError) > 30) {
    recommendations.push({
      part: 'EGR valve',
      recommendation: 'Have the EGR valve checked — it is not following its command and may need replacing.',
      reading: `EGR error ${egrError}%`,
      severity: 'attention',
    });
  }
  const oxygen = assessOxygenSensors(readings);
  const badSensor = oxygen.sensors.find((sensor) => sensor.status === 'attention');
  const worstTrim = oxygen.trims.reduce((worst, trim) => {
    if (trim.value == null) return worst;
    return Math.abs(trim.value) > Math.abs(worst?.value ?? 0) ? trim : worst;
  }, null);
  if (badSensor || (worstTrim && Math.abs(worstTrim.value) > 25)) {
    const sensorLabel = badSensor ? badSensor.key.replace('o2_', '').replace('b', 'Bank ').replace('s', ' Sensor ') : 'Bank 1 Sensor 1';
    const reading = badSensor
      ? `Oxygen sensor voltage ${badSensor.value} V`
      : `Fuel trim ${worstTrim.key} is ${worstTrim.value}%`;
    recommendations.push({
      part: `Oxygen sensor (${sensorLabel})`,
      recommendation: 'Have the oxygen sensor checked — it may need replacing.',
      reading,
      severity: 'attention',
    });
  }
  return recommendations;
}
// Note: engine oil temperature is Mode 01 PID 015C, which EV_PIDS in
// pids.js also uses for the hybrid system status. On hybrid/EV vehicles
// the same PID is therefore read as hybrid status, so oil temperature is
// not reliable there; filtering oil_temp out for EV/hybrid vehicles in
// LiveDataMode is a follow-up.
