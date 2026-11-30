import React, { useEffect, useState } from 'react';
import { DataType, SeverityLevel } from '@buswatch/svc-telemetry';
import { TelemetryAdminService } from '../services/TelemetryAdminService';

interface FilterState {
  selectedServices: Set<string>;
  selectedDataTypes: Set<DataType>;
  selectedSeverities: Set<SeverityLevel>;
  excludeFilter: string[];
}

interface LeftPanelProps {
  service: TelemetryAdminService;
  filters: FilterState;
  onFilterChange: (filters: FilterState) => void;
  eventCounts: Record<string, number>;
  severityCounts: Record<string, number>;
  connectionString: string;
}

const dataTypes: DataType[] = [
  'MessageData',
  'ExceptionData',
  'RemoteDependencyData',
  'RequestData',
  'EventData',
];

const severities: SeverityLevel[] = [0, 1, 2, 3, 4]; // Verbose, Information, Warning, Error, Critical

export const LeftPanel: React.FC<LeftPanelProps> = ({
  service,
  filters,
  onFilterChange,
  eventCounts,
  severityCounts,
  connectionString,
}) => {
  const [availableServices, setAvailableServices] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // Load available services from recent events
    service
      .getEvents({ limit: 1000 })
      .then(response => {
        const services = new Set(response.events.map(e => e.tags?.roleName || 'Unknown'));
        setAvailableServices(Array.from(services));
      })
      .catch(err => console.error('Failed to load services:', err));
  }, [service]);

  const handleServiceToggle = (serviceName: string) => {
    const updated = new Set(filters.selectedServices);
    if (updated.has(serviceName)) {
      updated.delete(serviceName);
    } else {
      updated.add(serviceName);
    }
    onFilterChange({ ...filters, selectedServices: updated });
  };

  const handleDataTypeToggle = (dataType: DataType) => {
    const updated = new Set(filters.selectedDataTypes);
    if (updated.has(dataType)) {
      updated.delete(dataType);
    } else {
      updated.add(dataType);
    }
    onFilterChange({ ...filters, selectedDataTypes: updated });
  };

  const handleSeverityToggle = (severity: SeverityLevel) => {
    const updated = new Set(filters.selectedSeverities);
    if (updated.has(severity)) {
      updated.delete(severity);
    } else {
      updated.add(severity);
    }
    onFilterChange({ ...filters, selectedSeverities: updated });
  };

  const handleCopyConnectionString = () => {
    service.copyToClipboard(connectionString);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="w-64 bg-slate-50 border-r border-slate-200 p-4 overflow-y-auto">
      <h2 className="text-lg font-bold text-slate-900 mb-4">Filters & Settings</h2>

      {/* Connection String Section */}
      <div className="mb-6 p-3 bg-blue-50 border border-blue-200 rounded">
        <h3 className="text-sm font-semibold text-blue-900 mb-2">Application Insights Connection</h3>
        <p className="text-xs text-blue-800 mb-2 font-mono break-all">{connectionString}</p>
        <button
          onClick={handleCopyConnectionString}
          className="text-xs px-2 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 transition"
        >
          {copied ? '✓ Copied' : 'Copy Connection String'}
        </button>
      </div>

      {/* Services Filter */}
      <div className="mb-4">
        <h3 className="text-sm font-semibold text-slate-900 mb-2">Services</h3>
        {availableServices.length === 0 ? (
          <p className="text-xs text-slate-500">No services detected</p>
        ) : (
          <div className="space-y-1">
            {availableServices.map(service => (
              <label key={service} className="flex items-center text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={filters.selectedServices.has(service)}
                  onChange={() => handleServiceToggle(service)}
                  className="mr-2"
                />
                <span className="text-slate-700">{service}</span>
                <span className="ml-auto text-slate-500 font-mono">
                  ({eventCounts[service] || 0})
                </span>
              </label>
            ))}
          </div>
        )}
      </div>

      {/* Data Types Filter */}
      <div className="mb-4">
        <h3 className="text-sm font-semibold text-slate-900 mb-2">Data Types</h3>
        <div className="space-y-1">
          {dataTypes.map(dt => (
            <label key={dt} className="flex items-center text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={filters.selectedDataTypes.has(dt)}
                onChange={() => handleDataTypeToggle(dt)}
                className="mr-2"
              />
              <span className="text-slate-700">{dt}</span>
              <span className="ml-auto text-slate-500 font-mono">
                ({eventCounts[dt] || 0})
              </span>
            </label>
          ))}
        </div>
      </div>

      {/* Severity Filter */}
      <div>
        <h3 className="text-sm font-semibold text-slate-900 mb-2">Severity</h3>
        <div className="space-y-1">
          {severities.map(severity => {
            const labels: Record<SeverityLevel, string> = {
              0: 'Verbose',
              1: 'Information',
              2: 'Warning',
              3: 'Error',
              4: 'Critical',
            };
            return (
              <label key={severity} className="flex items-center text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={filters.selectedSeverities.has(severity)}
                  onChange={() => handleSeverityToggle(severity)}
                  className="mr-2"
                />
                <span className="text-slate-700">{labels[severity]}</span>
                <span className="ml-auto text-slate-500 font-mono">
                  ({severityCounts[labels[severity]] || 0})
                </span>
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
};
