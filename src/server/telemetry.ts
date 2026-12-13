/** OpenTelemetry tracing. Enabled only when OTEL_EXPORTER_OTLP_ENDPOINT is set. */
export async function startTelemetry(serviceName: string) {
  if (!process.env.OTEL_EXPORTER_OTLP_ENDPOINT) return;
  const { NodeSDK } = await import('@opentelemetry/sdk-node');
  const { getNodeAutoInstrumentations } = await import('@opentelemetry/auto-instrumentations-node');
  const { OTLPTraceExporter } = await import('@opentelemetry/exporter-trace-otlp-http');
  new NodeSDK({ serviceName, traceExporter: new OTLPTraceExporter(), instrumentations: [getNodeAutoInstrumentations()] }).start();
}
