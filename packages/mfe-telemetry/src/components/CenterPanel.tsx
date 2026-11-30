import React, { useEffect, useState } from 'react';
import { TelemetryEvent } from '@buswatch/svc-telemetry';
import { TelemetryAdminService } from '../services/TelemetryAdminService';

interface CenterPanelProps {
  service: TelemetryAdminService;
  operationIdFilter?: string;
  onOperationIdSelect: (operationId: string | undefined) => void;
  events: TelemetryEvent[];
  isLive: boolean;
  onLiveToggle: () => void;
  onEventSelect: (event: TelemetryEvent) => void;
  selectedEventId?: string;
}

const severityColors: Record<number, string> = {
  0: 'bg-gray-100 text-gray-800',
  1: 'bg-blue-100 text-blue-800',
  2: 'bg-yellow-100 text-yellow-800',
  3: 'bg-orange-100 text-orange-800',
  4: 'bg-red-100 text-red-800',
};

const severityLabels: Record<number, string> = {
  0: 'Verbose',
  1: 'Info',
  2: 'Warning',
  3: 'Error',
  4: 'Critical',
};

const dataTypeIcons: Record<string, string> = {
  MessageData: '💬',
  ExceptionData: '⚠️',
  RemoteDependencyData: '🔗',
  RequestData: '📨',
  EventData: '📊',
};

export const CenterPanel: React.FC<CenterPanelProps> = ({
  service,
  operationIdFilter,
  onOperationIdSelect,
  events,
  isLive,
  onLiveToggle,
  onEventSelect,
  selectedEventId,
}) => {
  const [searchOperationId, setSearchOperationId] = useState(operationIdFilter || '');
  const [filteredEvents, setFilteredEvents] = useState<TelemetryEvent[]>(events);

  useEffect(() => {
    setFilteredEvents(events);
  }, [events]);

  const handleOperationIdSearch = (operationId: string) => {
    setSearchOperationId(operationId);
    if (operationId.trim()) {
      onOperationIdSelect(operationId.trim());
    } else {
      onOperationIdSelect(undefined);
    }
  };

  return (
    <div className="flex-1 bg-white border-r border-slate-200 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="border-b border-slate-200 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">Live Stream</h2>
          <button
            onClick={onLiveToggle}
            className={`px-4 py-2 rounded font-semibold text-sm transition ${
              isLive
                ? 'bg-green-600 text-white hover:bg-green-700'
                : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
            }`}
          >
            {isLive ? '◉ LIVE' : '⊙ PAUSED'}
          </button>
        </div>

        {/* Operation ID Search */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Filter by Operation ID (Trace Correlator)
          </label>
          <input
            type="text"
            value={searchOperationId}
            onChange={e => handleOperationIdSearch(e.target.value)}
            placeholder="e.g., |abc123def456"
            className="w-full px-3 py-2 border border-slate-300 rounded text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        {/* Event Count */}
        <div className="text-xs text-slate-600 font-mono">
          {filteredEvents.length} events loaded
        </div>
      </div>

      {/* Events Feed */}
      <div className="flex-1 overflow-y-auto space-y-1 p-2">
        {filteredEvents.length === 0 ? (
          <div className="flex items-center justify-center h-full text-slate-500">
            <p>No events yet. Waiting for telemetry...</p>
          </div>
        ) : (
          filteredEvents.map((event, idx) => {
            const severity = event.baseData?.severityLevel || 0;
            const dataType = event.data?.baseType || 'Unknown';
            const operationId = event.tags?.['ai.operation.id'] || '-';
            const duration =
              event.baseData?.duration ||
              `${event.baseData?.responseCode || 'N/A'}`;

            return (
              <div
                key={`${event.time}-${idx}`}
                onClick={() => onEventSelect(event)}
                className={`p-3 rounded border cursor-pointer transition ${
                  selectedEventId === `${event.time}-${idx}`
                    ? 'bg-blue-50 border-blue-300'
                    : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-start gap-2">
                  {/* Type Icon & Badge */}
                  <span className="text-lg flex-shrink-0">
                    {dataTypeIcons[dataType] || '📌'}
                  </span>

                  <div className="flex-1 min-w-0">
                    {/* Severity & Type */}
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span
                        className={`text-xs px-2 py-1 rounded font-semibold ${
                          severityColors[severity]
                        }`}
                      >
                        {severityLabels[severity]}
                      </span>
                      <span className="text-xs bg-slate-200 text-slate-700 px-2 py-1 rounded">
                        {dataType}
                      </span>
                    </div>

                    {/* Message / Title */}
                    <p className="text-sm text-slate-900 font-medium truncate mb-1">
                      {event.baseData?.message ||
                        event.baseData?.name ||
                        'No message'}
                    </p>

                    {/* Operation ID & Duration */}
                    <div className="flex items-center gap-2 text-xs text-slate-600 font-mono">
                      <span className="bg-slate-100 px-2 py-1 rounded truncate">
                        {operationId}
                      </span>
                      <span className="text-slate-500">
                        {duration}
                      </span>
                      <span className="text-slate-400 ml-auto">
                        {new Date(event.time).toLocaleTimeString()}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
