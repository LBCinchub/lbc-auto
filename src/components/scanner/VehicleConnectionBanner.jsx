import React, { useState, useEffect } from "react";
import { Car, Bluetooth, WifiOff, X, ChevronRight, Loader2, RotateCcw } from "lucide-react";
import { formatAdapterVoltage } from "@/lib/obd/validateLiveData";

// Connection banner for the AI Scanner. The CONNECT button must always show
// what is happening: connecting, connected, or failed with the reason. A
// failed connection used to clear its reason after a few seconds, so the
// technician was left guessing; the last failure reason is now kept until
// the next connect attempt or a successful connection.
export default function VehicleConnectionBanner({
  selectedVehicle,
  connState,
  adapterName,
  protocol,
  voltage,
  vin,
  onConnect,
  onDisconnect,
  onVehicleChange,
  connError,
}) {
  const vehicleDesc = selectedVehicle
    ? `${selectedVehicle.year || ""} ${selectedVehicle.make || ""} ${selectedVehicle.model || ""}`.trim()
    : "No vehicle selected";

  const connected = connState === "connected";
  const displayVin = vin || selectedVehicle?.vin || "";

  // Keep the last connection failure reason visible. It is cleared only by
  // a new connect attempt or a successful connection, never by a timer.
  const [lastError, setLastError] = useState(null);
  useEffect(() => {
    if (connError) setLastError(connError);
    if (connState === "connected" || connState === "connecting") setLastError(null);
  }, [connError, connState]);
  const shownError = connState !== "connected" && connState !== "connecting" ? connError || lastError : null;

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-2xl overflow-hidden">
      <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-gray-800">
        {/* VEHICLE */}
        <div className="p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-gray-800 flex items-center justify-center shrink-0">
            <Car className="w-5 h-5 text-emerald-400" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="text-sm font-bold text-white truncate">{vehicleDesc}</p>
              <span className="text-[11px] text-gray-400 shrink-0">
                {selectedVehicle?.license_plate || selectedVehicle?.license || ""}
              </span>
            </div>
            <p className="text-[11px] text-gray-500 mt-0.5">
              {selectedVehicle?.odometer != null
                ? `${Number(selectedVehicle.odometer).toLocaleString()} km`
                : "—"}
            </p>
            {displayVin ? (
              <p className="text-[11px] text-gray-500 mt-0.5">VIN: {displayVin}</p>
            ) : connected ? (
              <p className="text-[11px] text-amber-400/80 mt-0.5">VIN: not available</p>
            ) : null}
          </div>
          <button
            onClick={onVehicleChange}
            className="shrink-0 flex items-center gap-1 text-[11px] font-medium text-white bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-full px-2.5 py-1.5 transition-colors"
          >
            Change <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* ADAPTER */}
        <div className="p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-gray-800 flex items-center justify-center shrink-0">
            <Bluetooth className="w-5 h-5 text-blue-400" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="text-sm font-bold text-white truncate">{adapterName || "OBD Adapter"}</p>
              {connState === "connected" ? (
                <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-400 shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Connected
                </span>
              ) : connState === "connecting" ? (
                <span className="flex items-center gap-1 text-[11px] font-medium text-amber-400 shrink-0">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Connecting...
                </span>
              ) : connState === "error" ? (
                <span className="text-[11px] font-medium text-red-400 shrink-0">Connection failed</span>
              ) : (
                <span className="text-[11px] text-gray-500 shrink-0">Not connected</span>
              )}
            </div>
            <p className="text-[11px] text-gray-500 mt-0.5">
              Protocol: {protocol || "Not detected"} · {formatAdapterVoltage(voltage) ?? "—"}
            </p>
          </div>
          {connected ? (
            <button
              onClick={onDisconnect}
              className="shrink-0 flex items-center gap-1.5 text-[11px] font-medium text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 rounded-full px-3 py-1.5 transition-colors"
            >
              <WifiOff className="w-3.5 h-3.5" /> Disconnect
            </button>
          ) : (
            <button
              onClick={onConnect}
              disabled={connState === "connecting"}
              className="shrink-0 flex items-center gap-1.5 text-[11px] font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-60 rounded-full px-3 py-1.5 transition-colors"
            >
              {connState === "connecting" ? (
                <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Connecting...</>
              ) : (
                <><Bluetooth className="w-3.5 h-3.5" /> Connect</>
              )}
            </button>
          )}
        </div>
      </div>
      {shownError ? (
        <div className="px-4 py-2.5 bg-red-500/10 border-t border-red-500/20 flex items-start gap-2">
          <X className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />
          <p className="flex-1 text-xs text-red-300">{shownError}</p>
          <button
            onClick={onConnect}
            disabled={connState === "connecting"}
            className="flex shrink-0 items-center gap-1 rounded-full border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-200 hover:bg-red-500/20 disabled:opacity-60"
          >
            <RotateCcw className="h-3 w-3" /> Try again
          </button>
        </div>
      ) : null}
    </div>
  );
}
