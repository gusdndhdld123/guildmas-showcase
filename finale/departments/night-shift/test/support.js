import { Worker } from 'node:worker_threads';

/** Calls an exported function in a worker thread and gives up after `timeoutMs`, ending the worker. */
export function callInWorker(moduleUrl, exportName, args, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const source = `
      const { workerData, parentPort } = require('node:worker_threads');
      import(workerData.url)
        .then((module) => parentPort.postMessage({ ok: true, value: module[workerData.name](...workerData.args) }))
        .catch((error) => parentPort.postMessage({ ok: false, error: String(error) }));
    `;
    const worker = new Worker(source, { eval: true, workerData: { url: moduleUrl.href, name: exportName, args } });
    const timer = setTimeout(() => {
      worker.terminate();
      reject(new Error(`${exportName} did not finish within ${timeoutMs} ms`));
    }, timeoutMs);
    worker.on('message', (message) => {
      clearTimeout(timer);
      worker.terminate();
      if (message.ok) resolve(message.value);
      else reject(new Error(message.error));
    });
    worker.on('error', (error) => {
      clearTimeout(timer);
      worker.terminate();
      reject(error);
    });
  });
}
