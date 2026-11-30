import React, { useEffect, useState } from 'react';
import { DataType, SeverityLevel, TelemetryEvent, TelemetryStatus } from '@buswatch/svc-telemetry';
import { TelemetryAdminService } from './services/TelemetryAdminService';
import { LeftPanel } from './components/LeftPanel';
import { CenterPanel } from './components/CenterPanel';
import { RightPanel } from './components/RightPanel';
import './App.css';

interface FilterState {
  selectedServices: Set<string>;
  selectedDataTypes: Set<DataType>;
  selectedSeverities: Set<SeverityLevel>;
  excludeFilter: string[];
}

export function App() {
  const [service] = useState(() => new TelemetryAdminService());
  const [events, setEvents] = useState<TelemetryEvent[]>([]);
  const [status, setStatus] = useState<TelemetryStatus | null>(null);
  const [isLive, setIsLive] = useState(true);
  const [selectedEvent, setSelectedEvent] = useState<TelemetryEvent | undefined>();
  const [selectedEventId, setSelectedEventId] = useState<string | undefined>();
  const [connectionString, setConnectionString] = useState('InstrumentationKey=...;IngestionEndpoint=http://...');
  const [eventCounts, setEventCounts] = useState<Record<string, number>>({});
  const [severityCounts, setSeverityCounts] = useState<Record<string, number>>({});
  const [filters, setFilters] = useState<FilterState>({
    selectedServices: new Set(),
    selectedDataTypes: new Set(),
    selectedSeverities: new Set(),
    excludeFilter: [],
  });
  const [operationIdFilter, setOperationIdFilter] = useState<string | undefined>();

  // Polling for new events
  useEffect(() => {
    if (!isLive) return;

    const pollInterval = setInterval(async () => {
      try {
        const response = await service.getEvents({
          operationId: operationIdFilter,
          limit: 500,
        });

        const filtered = response.events.filter(event => {
          const service = event.tags?.roleName || 'Unknown';
          const dataType = event.data?.baseType;
          const severity = event.baseData?.severityLevel || 0;

          // Apply filters
          if (
            filters.selectedServices.size > 0 &&
            !filters.selectedServices.has(service)
          ) {
            return false;
          }
          if (
            filters.selectedDataTypes.size > 0 &&
            !filters.selectedDataTypes.has(dataType)
          ) {
            return false;
          }
          if (
            filters.selectedSeverities.size > 0 &&
            !filters.selectedSeverities.has(severity)
          ) {
            return false;
          }

          return true;
        });

        setEvents(filtered);

        // Calculate counts
        const counts: Record<string, number> = {};
        const sevCounts: Record<string, number> = {
          Verbose: 0,
          Information: 0,
          Warning: 0,
          Error: 0,
          Critical: 0,
        };

        response.events.forEach(e => {
          const service = e.tags?.roleName || 'Unknown';
          const dataType = e.data?.baseType || 'Unknown';
          const severity = e.baseData?.severityLevel || 0;

          counts[service] = (counts[service] || 0) + 1;
          counts[dataType] = (counts[dataType] || 0) + 1;

          const sevLabel = ['Verbose', 'Information', 'Warning', 'Error', 'Critical'][severity];
          sevCounts[sevLabel] = (sevCounts[sevLabel] || 0) + 1;
        });

        setEventCounts(counts);
        setSeverityCounts(sevCounts);

        // Get status
        const statusResponse = await service.getStatus();
        setStatus(statusResponse);
        setConnectionString(statusResponse.connectionString || 'No connection string configured');
      } catch (err) {
        console.error('Failed to fetch events:', err);
      }
    }, 1000);

    return () => clearInterval(pollInterval);
  }, [isLive, operationIdFilter, filters, service]);

  const handleFilterChange = (newFilters: FilterState) => {
    setFilters(newFilters);
  };

  const handleEventSelect = (event: TelemetryEvent, idx?: number) => {
    setSelectedEvent(event);
    setSelectedEventId(idx !== undefined ? `${event.time}-${idx}` : undefined);
  };

  return (
    <div className="flex flex-col h-screen bg-white">
      {/* Status Header */}
      <div className="bg-gradient-to-r from-blue-600 to-blue-700 text-white px-6 py-3 shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">Application Insights Live Telemetry</h1>
            <p className="text-sm text-blue-100">
              {status
                ? `${status.eventCount} events | Buffer ${((status.bufferIndex / (status.bufferSize || 1)) * 100).toFixed(1)}%`
                : 'Loading...'}
            </p>
          </div>
          <div className="text-sm text-blue-100">
            <p>🚀 Stream connected • Flushing every 100ms</p>
          </div>
        </div>
      </div>

      {/* Main 3-Column Layout */}
      <div className="flex flex-1 overflow-hidden">
        <LeftPanel
          service={service}
          filters={filters}
          onFilterChange={handleFilterChange}
          eventCounts={eventCounts}
          severityCounts={severityCounts}
          connectionString={connectionString}
        />

        <CenterPanel
          service={service}
          operationIdFilter={operationIdFilter}
          onOperationIdSelect={setOperationIdFilter}
          events={events}
          isLive={isLive}
          onLiveToggle={() => setIsLive(!isLive)}
          onEventSelect={handleEventSelect}
          selectedEventId={selectedEventId}
        />

        <RightPanel selectedEvent={selectedEvent} />
      </div>
    </div>
  );
}

export default App;
