import { NativeModules } from 'react-native';

export type SqlValue = string | number | null;
export interface Stmt {
  sql: string;
  params?: SqlValue[];
  /** Abort + rollback the whole transaction unless exactly one ('one') or at least one ('some') row changed. */
  expect?: 'one' | 'some';
  error?: string;
}
export interface ExecResult {
  changes: number;
  insertId: number;
}
export interface SqlDb {
  query<T = any>(sql: string, params?: SqlValue[]): Promise<T[]>;
  execute(sql: string, params?: SqlValue[]): Promise<ExecResult>;
  transaction(stmts: Stmt[]): Promise<ExecResult[]>;
}

export class ExpectationError extends Error {}

const nativeDb: SqlDb = {
  query: (sql, params = []) => NativeModules.TLDatabase.query(sql, params),
  execute: (sql, params = []) => NativeModules.TLDatabase.execute(sql, params),
  transaction: async stmts => {
    try {
      return await NativeModules.TLDatabase.transaction(stmts);
    } catch (e: any) {
      if (e?.code === 'E_EXPECT') throw new ExpectationError(e.message);
      throw e;
    }
  },
};

let current: SqlDb = nativeDb;
export const db = (): SqlDb => current;
/** Used by tests to inject an in-memory SQLite implementation. */
export const setDb = (d: SqlDb) => {
  current = d;
};

export const now = () => Date.now();
