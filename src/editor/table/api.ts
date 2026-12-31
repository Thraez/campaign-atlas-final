/** The calls behind the table's bar (R-123, part 5). Each answers with how the table stands. */
import type { TableView } from "@/atlas/table/messages";
import { DEV_EDITOR_V2_PATHS as PATHS } from "../../../scripts/atlas/devRoutes";
import { call, post } from "../api";
import type { TableInfo, TableMode } from "./types";

type Reply = { table?: TableInfo | null };

export interface TableApi {
  /** Null: no table was opened since the server started. */
  info(): Promise<TableInfo | null>;
  open(campaign: string): Promise<TableInfo | null>;
  view(view: TableView): Promise<TableInfo | null>;
  mode(mode: TableMode): Promise<TableInfo | null>;
  show(): Promise<TableInfo | null>;
  close(): Promise<TableInfo | null>;
}

const say = async (url: string, body: unknown = {}) =>
  (await post<Reply>(url, JSON.stringify(body))).table ?? null;

export const tableApi: TableApi = {
  info: async () => (await call<Reply>(PATHS.table)).table ?? null,
  open: (campaign) => say(PATHS.tableOpen, { campaign }),
  view: (view) => say(PATHS.tableView, view),
  mode: (mode) => say(PATHS.tableMode, { mode }),
  show: () => say(PATHS.tableShow),
  close: () => say(PATHS.tableClose),
};
