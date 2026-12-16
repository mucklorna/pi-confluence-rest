import { createTools, type ToolCall, type ToolDeps } from "../extensions/confluence/tools/index.ts";

type JsonFn = (method: string, path: string, options?: any) => unknown;

export interface MakeDepsOptions {
  readOnly?: boolean;
  confirm?: (action: string) => boolean | Promise<boolean>;
  json?: JsonFn;
  files?: Record<string, Uint8Array>;
  onConfirm?: (action: string) => void;
  onRead?: (path: string) => void;
}

interface TestState {
  confirm: (action: string) => Promise<boolean>;
}

const states = new WeakMap<ToolDeps, TestState>();

export function makeDeps(opts: MakeDepsOptions = {}) {
  const calls: any[] = [];
  const confirmed: string[] = [];
  const reads: string[] = [];
  const writes: Array<{ path: string; bytes: number }> = [];
  const order: string[] = [];

  const client = {
    config: { baseUrl: "https://x.test", token: "t", readOnly: opts.readOnly ?? false },
    json: async (method: string, path: string, options?: any) => {
      calls.push({ method, path, options });
      return opts.json ? opts.json(method, path, options) : { ok: true };
    },
    upload: async (path: string, files: any[], fields?: any, options?: any) => {
      calls.push({ upload: path, files, fields, options });
      return { id: "a1" };
    },
    download: async (url: string, options?: any) => {
      calls.push({ download: url, options });
      return new Uint8Array([1, 2, 3]);
    },
  } as unknown as ToolDeps["client"];

  const deps: ToolDeps = {
    client,
    readFile: async (path) => {
      reads.push(path);
      order.push(`read:${path}`);
      opts.onRead?.(path);
      return opts.files?.[path] ?? new Uint8Array([9]);
    },
    writeFile: async (path, data) => {
      writes.push({ path, bytes: data.length });
      calls.push({ writeFile: path, bytes: data.length });
      order.push(`write:${path}`);
    },
  };

  const confirm = async (action: string) => {
    confirmed.push(action);
    order.push(`confirm:${action}`);
    opts.onConfirm?.(action);
    return opts.confirm ? await opts.confirm(action) : true;
  };
  states.set(deps, { confirm });

  return { deps, calls, confirmed, reads, writes, order };
}

export async function runTool(
  deps: ToolDeps,
  name: string,
  args: any,
  call: Partial<ToolCall> = {},
): Promise<unknown> {
  const found = createTools(deps).find((t) => t.name === name);
  if (!found) throw new Error(`no tool ${name}`);
  const state = states.get(deps);
  const confirm = call.confirm ?? state?.confirm ?? (async () => true);
  return found.run(args, { confirm, signal: call.signal });
}
