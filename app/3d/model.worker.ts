import { parseModel, type Model } from "./model";

export type Result = { model: Model } | { error: string };

self.onmessage = async (event: MessageEvent<File | string>) => {
  try {
    let source: Blob | string = event.data;
    if (typeof source === "string") {
      const response = await fetch(source);
      if (!response.ok) throw new Error("Could not load the sample drawing.");
      source = await response.blob();
    }
    const model = parseModel(await source.text());
    const transfers = model.layers.flatMap(({ triangles, edges, lines }) => [triangles.buffer, edges.buffer, lines.buffer]);
    self.postMessage({ model } satisfies Result, { transfer: transfers });
  } catch (reason) {
    self.postMessage({ error: reason instanceof Error ? reason.message : "Could not open this DXF." } satisfies Result);
  }
};
