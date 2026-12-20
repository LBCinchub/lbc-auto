/**
 * OBD2 PID definitions — formulas, ranges, and smart alert thresholds.
 * Used by Live Data mode for real-time sensor polling and gauge rendering.
 */

export const LIVE_PIDS = [
  { pid: '010C', key: 'rpm', name: 'Engine RPM', unit: 'rpm', formula: (A, B) => ((A * 256 + B) / 4), min: 0, max: 8000, warn: 6500, crit: 7500, icon: 'tachometer' },
  { pid: '010D', key: 'speed', name: 'Vehicle Speed', unit: 'km/h', formula: (A) => A, min: 0, max: 200, icon: 'gauge' },
  { pid: '0105', key: 'coolant', name: 'Coolant Temp', unit: '°C', formula: (A) => (A - 40), min: 0, max: 130, warn: 105, crit: 115, icon: 'thermometer' },
  { pid: '0111', key: 'throttle', name: 'Throttle Position', unit: '%', formula: (A) => Math.round((A * 100 / 255) * 10) / 10, min: 0, max: 100, icon: 'percent' },
  { pid: '0110', key: 'maf', name: 'MAF Air Flow', unit: 'g/s', formula: (A, B) => Math.round(((A * 256 + B) / 100) * 10) / 10, min: 0, max: 200, icon: 'wind' },
  { pid: '0106', key: 'stft_b1', name: 'Short Fuel Trim B1', unit: '%', formula: (A) => Math.round(((A - 128) * 100 / 128) * 10) / 10, min: -30, max: 30, warn: 15, crit: 25, icon: 'fuel' },
  { pid: '0107', key: 'ltft_b1', name: 'Long Fuel Trim B1', unit: '%', formula: (A) => Math.round(((A - 128) * 100 / 128) * 10) / 10, min: -30, max: 30, warn: 15, crit: 25, icon: 'fuel' },
  { pid: '0114', key: 'o2_b1s1', name: 'O2 Sensor B1S1', unit: 'V', formula: (A) => Math.round((A / 200) * 100) / 100, min: 0, max: 1, icon: 'activity' },
  { pid: '0115', key: 'o2_b1s2', name: 'O2 Sensor B1S2', unit: 'V', formula: (A, B) => Math.round((A / 200) * 100) / 100, min: 0, max: 1, icon: 'activity' },
  { pid: '010F', key: 'intake_temp', name: 'Intake Air Temp', unit: '°C', formula: (A) => (A - 40), min: -20, max: 80, icon: 'thermometer' },
  { pid: '0142', key: 'battery', name: 'Battery Voltage', unit: 'V', formula: (A, B) => Math.round(((A * 256 + B) / 1000) * 100) / 100, min: 0, max: 16, warn: 12.0, crit: 10.5, icon: 'battery' },
  { pid: '010E', key: 'ign_timing', name: 'Ignition Timing', unit: '°BTDC', formula: (A) => Math.round((A / 2 - 64) * 10) / 10, min: -20, max: 60, icon: 'zap' },
  { pid: '012F', key: 'fuel_level', name: 'Fuel Level', unit: '%', formula: (A) => Math.round((A * 100 / 255) * 10) / 10, min: 0, max: 100, icon: 'fuel' },
  { pid: '0133', key: 'baro', name: 'Barometric Pressure', unit: 'kPa', formula: (A) => A, min: 50, max: 110, icon: 'compass' },
  { pid: '0143', key: 'abs_load', name: 'Absolute Load', unit: '%', formula: (A, B) => Math.round(((A * 256 + B) * 100 / 255) * 10) / 10, min: 0, max: 100, icon: 'percent' },
];

export const EV_PIDS = [
  { pid: '015B', key: 'hv_battery_life', name: 'Hybrid Battery Life', unit: '%', formula: (A) => A, min: 0, max: 100, warn: 40, crit: 20, icon: 'battery-charging' },
  { pid: '015C', key: 'hv_system_status', name: 'Hybrid System Status', unit: '', formula: (A) => A, min: 0, max: 4, icon: 'zap' },
  { pid: '2101', key: 'hv_soc', name: 'HV Battery SOC', unit: '%', enhanced: true, formula: (A) => A, min: 0, max: 100, warn: 30, crit: 15, icon: 'battery-charging' },
  { pid: '2102', key: 'hv_temp', name: 'HV Battery Temp', unit: '°C', enhanced: true, formula: (A) => A - 40, min: -20, max: 80, warn: 55, crit: 65, icon: 'thermometer' },
  { pid: '2104', key: 'hv_voltage', name: 'HV Battery Voltage', unit: 'V', enhanced: true, formula: (A, B) => ((A * 256 + B) / 10), min: 0, max: 300, icon: 'zap' },
  { pid: '2109', key: 'inverter_temp', name: 'HV Inverter Temp', unit: '°C', enhanced: true, formula: (A) => A - 40, min: -20, max: 100, warn: 75, crit: 90, icon: 'thermometer' },
];

/** Evaluate live data readings and return any threshold-based alerts */
export function checkAlerts(liveData) {
  const alerts = [];

  const coolant = liveData['coolant']?.value;
  if (coolant != null && coolant > 115) {
    alerts.push({ level: 'critical', icon: 'thermometer', msg: 'OVERHEATING — stop engine immediately' });
  } else if (coolant != null && coolant > 105) {
    alerts.push({ level: 'warning', icon: 'thermometer', msg: `Coolant at ${coolant}°C — engine running hot` });
  }

  const battery = liveData['battery']?.value;
  if (battery != null && battery < 10.5) {
    alerts.push({ level: 'critical', icon: 'battery', msg: `Battery at ${battery}V — critical voltage` });
  } else if (battery != null && battery < 12.0) {
    alerts.push({ level: 'warning', icon: 'battery', msg: `Battery at ${battery}V — battery/alternator issue` });
  }

  const stft = liveData['stft_b1']?.value;
  const ltft = liveData['ltft_b1']?.value;
  if (stft != null && Math.abs(stft) > 25) {
    alerts.push({ level: 'critical', icon: 'fuel', msg: `Short fuel trim at ${stft}% — major vacuum leak or fuel issue` });
  } else if (ltft != null && Math.abs(ltft) > 15) {
    alerts.push({ level: 'warning', icon: 'fuel', msg: `Long fuel trim at ${ltft}% — system compensating for a problem` });
  }

  const o2 = liveData['o2_b1s1']?.value;
  if (o2 != null && Math.abs(o2 - 0.45) < 0.02) {
    alerts.push({ level: 'warning', icon: 'activity', msg: 'O2 sensor stuck at 0.45V — sensor may be lazy or failed' });
  }

  return alerts;
}

/** Determine gauge status color from value vs thresholds */
export function getGaugeStatus(pid, value) {
  if (value == null) return 'normal';
  if (pid.crit != null && value >= pid.crit) return 'critical';
  if (pid.warn != null && value >= pid.warn) return 'warning';
  return 'normal';
}

/** Detect if vehicle is likely hybrid/EV based on fuel type or make/model */
export function isLikelyHybrid(vehicle) {
  if (!vehicle) return false;
  const fuel = (vehicle.fuel_type || '').toLowerCase();
  if (fuel.includes('hybrid') || fuel.includes('electric') || fuel.includes('ev')) return true;
  const desc = `${vehicle.make || ''} ${vehicle.model || ''}`.toLowerCase();
  const hybridModels = ['prius', ' rav4 hybrid', ' camry hybrid', ' accord hybrid', ' highlander hybrid', ' ioniq', ' niro', ' prime'];
  return hybridModels.some(m => desc.includes(m));
}
// Extended scanner PIDs (Dec 2026, PR #4 follow-up): Bank 2 fuel trims and
// O2 sensors, EGR commanded/error, EVAP purge and engine oil temperature.
// Appended here so the existing LIVE_PIDS list is untouched. LIVE_PIDS is
// a mutable array, so the live-data poller and PID_BY_KEY pick these up.
// Oil temperature is PID 015C, which EV_PIDS already uses for the hybrid
// system status — LiveDataMode therefore does not poll oil_temp on
// EV/hybrid vehicles (see LiveDataMode activePids).
LIVE_PIDS.push(
  { pid: '0108', key: 'stft_b2', name: 'Short Term Fuel Trim Bank 2', unit: '%', min: -100, max: 100, formula: (a) => +(((a - 128) * 100) / 128).toFixed(1) },
  { pid: '0109', key: 'ltft_b2', name: 'Long Term Fuel Trim Bank 2', unit: '%', min: -100, max: 100, formula: (a) => +(((a - 128) * 100) / 128).toFixed(1) },
  { pid: '0116', key: 'o2_b2s1', name: 'O2 Sensor Bank 2 Sensor 1', unit: 'V', min: 0, max: 1.275, warn: 0.9, crit: 1.1, formula: (a) => +(a * 0.005).toFixed(3) },
  { pid: '0117', key: 'o2_b2s2', name: 'O2 Sensor Bank 2 Sensor 2', unit: 'V', min: 0, max: 1.275, warn: 0.9, crit: 1.1, formula: (a) => +(a * 0.005).toFixed(3) },
  { pid: '012C', key: 'egr_commanded', name: 'EGR Commanded', unit: '%', min: 0, max: 100, formula: (a) => Math.round((a * 100) / 255) },
  { pid: '012D', key: 'egr_error', name: 'EGR Error', unit: '%', min: -100, max: 100, warn: 30, crit: 50, warnLow: -30, critLow: -50, formula: (a) => +(((a * 100) / 127.5) - 100).toFixed(1) },
  { pid: '012E', key: 'evap_purge', name: 'EVAP Purge', unit: '%', min: 0, max: 100, formula: (a) => Math.round((a * 100) / 255) },
  { pid: '015C', key: 'oil_temp', name: 'Engine Oil Temperature', unit: '°C', min: -40, max: 180, warn: 140, crit: 160, formula: (a) => a - 40 },
);
for (const pid of LIVE_PIDS) {
  PID_BY_KEY[pid.pid] = pid;
}
// Extended alerts (Dec 2026, PR #4 follow-up): part-replacement
// recommendations for the new readings — battery/charging, oil
// temperature, EGR and oxygen sensors / fuel trims. checkAlerts is extended
// here, at the end of this file, so the new alerts appear in LiveDataMode's
// existing Alerts section without touching that component. The same
// thresholds live in extendedLiveData.js (buildPartRecommendations) and are
// covered by tests there. Only new alerts are added; the base alerts above
// already cover coolant temperature and a critically low battery.
const baseCheckAlerts = checkAlerts;
checkAlerts = function checkAlertsExtended(values) {
  const alerts = baseCheckAlerts(values);
  const valueOf = (key) => (values && values[key] ? values[key].value : undefined);
  const battery = valueOf('battery');
  const rpm = valueOf('rpm');
  if (battery != null && rpm != null && rpm > 0 && battery < 13.5) {
    alerts.push({ level: 'critical', message: `Alternator may need replacing — charging voltage ${battery} V with the engine running (normal 13.5-14.8 V). Have the alternator and charging system checked.` });
  }
  if (battery != null && rpm != null && rpm > 0 && battery > 14.8) {
    alerts.push({ level: 'critical', message: `Charging system may be overcharging — charging voltage ${battery} V with the engine running. Have the alternator and voltage regulator checked.` });
  }
  if (battery != null && (rpm == null || rpm === 0) && battery < 12.0 && battery >= 11.0) {
    alerts.push({ level: 'critical', message: `Battery may need replacing — battery voltage ${battery} V with the engine off. Have the battery load-tested.` });
  }
  const oil = valueOf('oil_temp');
  if (oil != null && oil > 160) {
    alerts.push({ level: 'critical', message: `Engine oil temperature is very high at ${oil} °C. Have the engine oil and oil cooling checked.` });
  }
  const egrError = valueOf('egr_error');
  if (egrError != null && Math.abs(egrError) > 30) {
    alerts.push({ level: 'critical', message: `EGR valve may need replacing — EGR error is ${egrError}%. The EGR valve is not following its command.` });
  }
  const trims = ['stft_b1', 'ltft_b1', 'stft_b2', 'ltft_b2'].map(valueOf).filter((v) => v != null);
  const worstTrim = trims.reduce((worst, v) => (Math.abs(v) > Math.abs(worst) ? v : worst), 0);
  const sensors = ['o2_b1s1', 'o2_b1s2', 'o2_b2s1', 'o2_b2s2'].map((key) => ({ key, value: valueOf(key) })).filter((sensor) => sensor.value != null);
  const badSensor = sensors.find((sensor) => sensor.value < 0.1 || sensor.value > 0.9 || (sensor.value >= 0.44 && sensor.value <= 0.46));
  if (badSensor || Math.abs(worstTrim) > 25) {
    const reading = badSensor ? `oxygen sensor ${badSensor.key} voltage ${badSensor.value} V` : `fuel trim ${worstTrim}%`;
    alerts.push({ level: 'critical', message: `Oxygen sensor may need replacing — ${reading}. Have the oxygen sensor checked.` });
  }
  return alerts;
};
