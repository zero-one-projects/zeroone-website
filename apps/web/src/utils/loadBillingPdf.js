export default async function loadBillingPdf(blob) {
  const [{ getDocument, PDFWorker }, { default: createWorker }, data] = await Promise.all([
    import('pdfjs-dist'),
    import('./createBillingPdfWorker'),
    blob.arrayBuffer()
  ]);
  const port = createWorker();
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
