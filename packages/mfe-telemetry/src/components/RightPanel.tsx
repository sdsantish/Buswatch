import React, { useState } from 'react';
import { TelemetryEvent } from '@buswatch/svc-telemetry';

interface RightPanelProps {
  selectedEvent?: TelemetryEvent;
}

export const RightPanel: React.FC<RightPanelProps> = ({ selectedEvent }) => {
  const [showRaw, setShowRaw] = useState(false);

  if (!selectedEvent) {
    return (
      <div className="w-96 bg-slate-50 border-l border-slate-200 p-6 flex items-center justify-center">
        <p className="text-slate-500 text-center">Select an event to view details</p>
      </div>
    );
  }

  const baseData = selectedEvent.baseData || {};
  const tags = selectedEvent.tags || {};

  return (
    <div className="w-96 bg-slate-50 border-l border-slate-200 overflow-y-auto">
      {/* Header */}
      <div className="sticky top-0 bg-white border-b border-slate-200 p-4 space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">Event Details</h3>
          <button
            onClick={() => setShowRaw(!showRaw)}
            className="text-xs px-2 py-1 bg-slate-200 text-slate-700 rounded hover:bg-slate-300 transition"
          >
            {showRaw ? 'View Formatted' : 'View Raw'}
          </button>
        </div>
        <p className="text-xs text-slate-600 font-mono">
          {new Date(selectedEvent.time).toLocaleString()}
        </p>
      </div>

      {/* Content */}
      <div className="p-4 space-y-4">
        {showRaw ? (
          // Raw JSON View
          <div>
            <h4 className="text-xs font-bold text-slate-900 mb-2 uppercase tracking-wide">
              Raw Envelope
            </h4>
            <pre className="text-xs bg-slate-100 p-3 rounded border border-slate-200 overflow-x-auto">
              {JSON.stringify(selectedEvent, null, 2)}
            </pre>
          </div>
        ) : (
          <>
            {/* Exception View */}
            {selectedEvent.data?.baseType === 'ExceptionData' &&
              baseData.exceptions &&
              baseData.exceptions.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold text-slate-900 mb-2 uppercase tracking-wide">
                    ⚠️ Exceptions
                  </h4>
                  <div className="space-y-3">
                    {baseData.exceptions.map((exc: any, idx: number) => (
                      <div
                        key={idx}
                        className="bg-red-50 border border-red-200 rounded p-3 text-xs space-y-1"
                      >
                        <p className="font-semibold text-red-900">{exc.typeName}</p>
                        <p className="text-red-800">{exc.message}</p>
                        {exc.parsedStack && exc.parsedStack.length > 0 && (
                          <details className="cursor-pointer">
                            <summary className="font-semibold text-red-700 hover:text-red-900">
                              Stack Trace ({exc.parsedStack.length} frames)
                            </summary>
                            <pre className="mt-2 bg-white p-2 rounded border border-red-100 overflow-x-auto text-xs font-mono">
                              {exc.parsedStack
                                .map(
                                  (frame: any) =>
                                    `at ${frame.method} (${frame.fileName}:${frame.line})`
                                )
                                .join('\n')}
                            </pre>
                          </details>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

            {/* Dependency View */}
            {selectedEvent.data?.baseType === 'RemoteDependencyData' && (
              <div>
                <h4 className="text-xs font-bold text-slate-900 mb-2 uppercase tracking-wide">
                  🔗 Dependency
                </h4>
                <div className="bg-blue-50 border border-blue-200 rounded p-3 space-y-2 text-xs">
                  <div>
                    <span className="font-semibold text-blue-900">Type:</span>
                    <span className="text-blue-800 ml-2">{baseData.type}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-blue-900">Target:</span>
                    <span className="text-blue-800 ml-2 font-mono break-all">
                      {baseData.target}
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-blue-900">Duration:</span>
                    <span className="text-blue-800 ml-2 font-mono">
                      {baseData.duration || 'N/A'}
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-blue-900">Result Code:</span>
                    <span
                      className={`ml-2 px-2 py-1 rounded font-mono ${
                        baseData.resultCode?.startsWith('2')
                          ? 'bg-green-100 text-green-800'
                          : baseData.resultCode?.startsWith('4') ||
                              baseData.resultCode?.startsWith('5')
                            ? 'bg-red-100 text-red-800'
                            : 'bg-slate-100 text-slate-800'
                      }`}
                    >
                      {baseData.resultCode || 'N/A'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Request View */}
            {selectedEvent.data?.baseType === 'RequestData' && (
              <div>
                <h4 className="text-xs font-bold text-slate-900 mb-2 uppercase tracking-wide">
                  📨 Request
                </h4>
                <div className="bg-green-50 border border-green-200 rounded p-3 space-y-2 text-xs">
                  <div>
                    <span className="font-semibold text-green-900">URL:</span>
                    <span className="text-green-800 ml-2 font-mono break-all">
                      {baseData.url || 'N/A'}
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-green-900">Status:</span>
                    <span
                      className={`ml-2 px-2 py-1 rounded font-mono ${
                        baseData.responseCode?.startsWith('2')
                          ? 'bg-green-100 text-green-800'
                          : baseData.responseCode?.startsWith('4') ||
                              baseData.responseCode?.startsWith('5')
                            ? 'bg-red-100 text-red-800'
                            : 'bg-slate-100 text-slate-800'
                      }`}
                    >
                      {baseData.responseCode || 'N/A'}
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-green-900">Duration:</span>
                    <span className="text-green-800 ml-2 font-mono">
                      {baseData.duration || 'N/A'}
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-green-900">Success:</span>
                    <span
                      className={`ml-2 px-2 py-1 rounded font-mono ${
                        baseData.success
                          ? 'bg-green-100 text-green-800'
                          : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {baseData.success ? 'Yes' : 'No'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Properties Table */}
            {Object.keys(baseData).length > 0 && (
              <div>
                <h4 className="text-xs font-bold text-slate-900 mb-2 uppercase tracking-wide">
                  Properties
                </h4>
                <div className="bg-white border border-slate-200 rounded overflow-hidden">
                  <table className="w-full text-xs">
                    <tbody>
                      {Object.entries(baseData).map(([key, value], idx) => (
                        <tr
                          key={idx}
                          className={
                            idx % 2 === 0 ? 'bg-slate-50' : 'bg-white'
                          }
                        >
                          <td className="border-b border-slate-200 p-2 font-semibold text-slate-700 w-1/3">
                            {key}
                          </td>
                          <td className="border-b border-slate-200 p-2 text-slate-600 font-mono break-all">
                            {typeof value === 'object'
                              ? JSON.stringify(value)
                              : String(value)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Tags */}
            {Object.keys(tags).length > 0 && (
              <div>
                <h4 className="text-xs font-bold text-slate-900 mb-2 uppercase tracking-wide">
                  Tags
                </h4>
                <div className="bg-white border border-slate-200 rounded overflow-hidden">
                  <table className="w-full text-xs">
                    <tbody>
                      {Object.entries(tags).map(([key, value], idx) => (
                        <tr
                          key={idx}
                          className={
                            idx % 2 === 0 ? 'bg-slate-50' : 'bg-white'
                          }
                        >
                          <td className="border-b border-slate-200 p-2 font-semibold text-slate-700 w-1/3">
                            {key}
                          </td>
                          <td className="border-b border-slate-200 p-2 text-slate-600 font-mono break-all">
                            {String(value)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
