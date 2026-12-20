import React from "react";
import { X, Bluetooth, ScanLine, Gauge, FileText, AlertTriangle, KeyRound, History } from "lucide-react";

// Real help for the AI Scanner. The (?) button in the scanner header used
// to open the vehicle panel instead, so it looked like it did nothing.
// This dialog explains how the scanner works, what each tab does, and what
// to do when the adapter sends bad data.
export default function ScannerHelpDialog({ open, onClose }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="AI Scanner help">
      <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-6 text-slate-200 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-white">LBC Auto AI Scanner \u2014 Help</h2>
            <p className="mt-1 text-sm text-slate-400">
              The scanner reads the vehicle through a Bluetooth ELM327 OBD-II adapter. It never invents readings: if the adapter sends bad data, or nothing at all, it says so instead of showing a number.
            </p>
          </div>
          <button onClick={onClose} aria-label="Close help" className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-5 text-sm">
          <section>
            <h3 className="flex items-center gap-2 font-semibold text-white"><Bluetooth className="h-4 w-4 text-blue-400" /> Connecting</h3>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-slate-300">
              <li>Plug the ELM327 adapter into the vehicle's OBD-II port (usually under the dashboard, driver's side) and switch the ignition on. The engine does not need to be running for a fault-code scan.</li>
              <li>Tap CONNECT and pick the adapter from the Bluetooth list. The button shows each step \u2014 searching, pairing, initialising \u2014 and stays on the failure reason if a step fails, so you can retry or pick a different adapter.</li>
              <li>Once connected, the scanner shows the protocol in use, the adapter voltage, and how many PIDs this vehicle actually supports.</li>
            </ol>
          </section>

          <section>
            <h3 className="flex items-center gap-2 font-semibold text-white"><ScanLine className="h-4 w-4 text-emerald-400" /> Scan tab</h3>
            <p className="mt-2 text-slate-300">Runs a full fault-code scan. Each code is shown with a plain-language description from the local DTC database. Codes the database does not know are labelled as such \u2014 the scanner never guesses a description. Past scans for the same vehicle are listed underneath, with codes that are new, cleared, or still present since the last scan.</p>
          </section>

          <section>
            <h3 className="flex items-center gap-2 font-semibold text-white"><Gauge className="h-4 w-4 text-amber-400" /> Live Data tab</h3>
            <p className="mt-2 text-slate-300">Shows live readings (RPM, speed, coolant temperature, and the rest) only for PIDs the vehicle supports. Every reading is checked against a plausible physical range before it is shown. The signal-quality badge at the top shows the share of readings that were valid in the last poll.</p>
          </section>

          <section>
            <h3 className="flex items-center gap-2 font-semibold text-white"><FileText className="h-4 w-4 text-purple-400" /> Tech Mode tab</h3>
            <p className="mt-2 text-slate-300">Shows the diagnostic session in detail: the raw OBD log, the AI analysis of the fault codes, emissions readiness, and freeze-frame data when the vehicle provides it.</p>
          </section>

          <section>
            <h3 className="flex items-center gap-2 font-semibold text-white"><AlertTriangle className="h-4 w-4 text-red-400" /> \u201cBad data from adapter\u201d</h3>
            <p className="mt-2 text-slate-300">If you see \u201cBad data from adapter \u2014 check the adapter/connection\u201d, the adapter sent values that cannot be real readings (out of range, garbled, or for a PID the vehicle does not support). The scanner hides those values instead of showing them. Check that the adapter is fully seated in the OBD-II port, move the phone closer to the adapter, try a different adapter if the problem keeps happening, and be aware that cheap clone adapters are a common cause.</p>
          </section>

          <section>
            <h3 className="flex items-center gap-2 font-semibold text-white"><KeyRound className="h-4 w-4 text-cyan-400" /> VIN</h3>
            <p className="mt-2 text-slate-300">When the selected vehicle has no VIN stored, the scanner reads it from the vehicle itself (OBD Mode 09) after connecting and shows it. If the vehicle does not provide a VIN, the scanner shows \u201cVIN not available\u201d \u2014 it never makes one up.</p>
          </section>

          <section>
            <h3 className="flex items-center gap-2 font-semibold text-white"><History className="h-4 w-4 text-slate-400" /> Scan history</h3>
            <p className="mt-2 text-slate-300">Every scan is saved for the vehicle it was run on, so you can compare a scan with the previous one for the same vehicle. Scans are kept per vehicle and per shop \u2014 one shop never sees another shop's scans.</p>
          </section>
        </div>

        <button onClick={onClose} className="mt-6 w-full rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500">
          Got it
        </button>
      </div>
    </div>
  );
}
