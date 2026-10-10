/// <reference lib="webworker" />

self.addEventListener('message', async (event: MessageEvent) => {
  // Validate incoming message structure
  if (!event.data || typeof event.data !== 'object') {
    return;
  }

  const { taskId, type, payload } = event.data;
  if (!taskId || typeof taskId !== 'string') {
    return;
  }

  const ALLOWED_TYPES = ['PING', 'GENERATE_REPORT', 'PARSE_EXCEL'];
  if (!ALLOWED_TYPES.includes(type)) {
    self.postMessage({
      taskId,
      success: false,
      error: `Tipe instruksi worker '${String(type)}' tidak diizinkan.`
    });
    return;
  }

  try {
    const resultBuffer: ArrayBuffer | null = null;

    if (type === 'PING') {
      self.postMessage({ taskId, success: true, message: 'Excel Worker Ready' });
      return;
    }

    self.postMessage({ taskId, success: true, data: resultBuffer });
  } catch (error) {
    self.postMessage({
      taskId,
      success: false,
      error: error instanceof Error ? error.message : 'Kegagalan pemrosesan Excel di Web Worker.'
    });
  }
});
