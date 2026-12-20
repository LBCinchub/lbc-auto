// Extended live-data sections for the AI Scanner: battery and charging,
// temperatures, valves, oxygen sensors and fuel trims, and parts that
// likely need replacing.
//
// `liveData` is the plain { pidKey: number } map from LiveDataMode. A key
// that is missing means the vehicle did not return that reading, and the
// section shows "not supported" for it — a value is never invented.
// Transmission fluid temperature and variable valve timing have no standard
// Mode 01 PID, so they are always shown as not supported (see
// extendedLiveData.js).

import {
  NOT_SUPPORTED,
  assessBattery,
  assessOxygenSensors,
  assessTemperatures,
  assessValves,
  buildPartRecommendations,
  formatReading,
  getReading,
} from '@/lib/obd/extendedLiveData';

function Section({ title, children }) {
  return (
    <section className="rounded-lg border border-gray-700 bg-gray-900 p-4">
      <h3 className="mb-3 text-base font-semibold text-white">{title}</h3>
      {children}
    </section>
  );
}

function ReadingRow({ label, value, unit, status, note }) {
  const shown = formatReading(value, unit);
  const isNotSupported = status === NOT_SUPPORTED || value == null;
  return (
    <div className="flex flex-col gap-1 border-b border-gray-800 py-2 last:border-b-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-gray-300">{label}</span>
        <span className={isNotSupported ? 'text-sm italic text-gray-500' : 'text-sm font-semibold text-white'}>
          {shown}
        </span>
      </div>
      {note && <p className="text-xs text-gray-400">{note}</p>}
    </div>
  );
}

export default function ExtendedLiveData({ liveData }) {
  const readings = liveData || {};
  const battery = assessBattery({
    battery: getReading(readings, 'battery'),
    rpm: getReading(readings, 'rpm'),
  });
  const temperatures = assessTemperatures(readings);
  const valves = assessValves(readings);
  const oxygen = assessOxygenSensors(readings);
  const recommendations = buildPartRecommendations(readings);
  const sensorLabels = {
    o2_b1s1: 'Oxygen sensor — Bank 1 Sensor 1',
    o2_b1s2: 'Oxygen sensor — Bank 1 Sensor 2',
    o2_b2s1: 'Oxygen sensor — Bank 2 Sensor 1',
    o2_b2s2: 'Oxygen sensor — Bank 2 Sensor 2',
  };
  const trimLabels = {
    stft_b1: 'Short term fuel trim — Bank 1',
    ltft_b1: 'Long term fuel trim — Bank 1',
    stft_b2: 'Short term fuel trim — Bank 2',
    ltft_b2: 'Long term fuel trim — Bank 2',
  };

  return (
    <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Section title="Battery and charging system">
        <div className="flex items-baseline justify-between gap-3 border-b border-gray-800 py-2">
          <span className="text-sm text-gray-300">Battery voltage</span>
          <span className={battery.status === NOT_SUPPORTED ? 'text-sm italic text-gray-500' : 'text-sm font-semibold text-white'}>
            {formatReading(getReading(readings, 'battery'), 'V')}
          </span>
        </div>
        <p className="mt-2 text-sm text-gray-200">{battery.summary}</p>
        <p className="mt-1 text-xs text-gray-400">{battery.detail}</p>
        <p className="mt-1 text-xs text-gray-400">{battery.cranking}</p>
      </Section>

      <Section title="Temperatures">
        {temperatures.map((reading) => (
          <ReadingRow key={reading.key} label={reading.label} value={reading.value} unit={reading.unit} status={reading.status} note={reading.note} />
        ))}
      </Section>

      <Section title="Valves">
        {valves.map((reading) => (
          <ReadingRow key={reading.key} label={reading.label} value={reading.value} unit={reading.unit} status={reading.status} note={reading.note} />
        ))}
      </Section>

      <Section title="Oxygen sensors and fuel trims">
        {oxygen.sensors.map((sensor) => (
          <ReadingRow key={sensor.key} label={sensorLabels[sensor.key]} value={sensor.value} unit={sensor.unit} status={sensor.status} note={sensor.note} />
        ))}
        {oxygen.trims.map((trim) => (
          <ReadingRow key={trim.key} label={trimLabels[trim.key]} value={trim.value} unit="%" status={trim.value == null ? NOT_SUPPORTED : 'ok'} note={null} />
        ))}
        <p className="mt-2 text-xs text-gray-400">{oxygen.fuelTrimNote}</p>
      </Section>

      <Section title="Parts that may need replacing">
        {recommendations.length === 0 ? (
          <p className="text-sm text-gray-300">No part replacement is recommended from the readings available.</p>
        ) : (
          <ul className="space-y-3">
            {recommendations.map((item, index) => (
              <li key={`${item.part}-${index}`} className="border-b border-gray-800 pb-2 last:border-b-0">
                <p className="text-sm font-semibold text-amber-300">{item.part} — may need replacing</p>
                <p className="mt-1 text-sm text-gray-200">{item.recommendation}</p>
                <p className="mt-1 text-xs text-gray-400">Based on: {item.reading}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
