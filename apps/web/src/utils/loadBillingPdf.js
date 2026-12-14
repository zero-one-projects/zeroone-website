export default async function loadBillingPdf(blob) {
  const [{ getDocument, PDFWorker }, data] = await Promise.all([
    import('pdfjs-dist'),
    blob.arrayBuffer()
  ]);
  const port = new Worker(new URL('pdfjs-dist/build/pdf.worker.mjs', import.meta.url), { type: 'module' });
  const worker = PDFWorker.create({ port });
  const task = getDocument({ data, worker, useWasm: false });

  return {
    promise: task.promise,
    async destroy() {
      try {
        await task.destroy();
      } finally {
        worker.destroy();
        port.terminate();
      }
    }
  };
}
