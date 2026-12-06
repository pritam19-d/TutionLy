package com.tutionly.core

import android.database.Cursor
import android.database.sqlite.SQLiteCursor
import android.database.sqlite.SQLiteDatabase
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableType
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import java.util.concurrent.Executors

/** Thin, generic SQLite bridge. All work runs on one serial background thread. */
class DbModule(ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = "TLDatabase"

  private val db: SQLiteDatabase get() = Db.get(reactApplicationContext)

  private fun run(promise: Promise, block: () -> Any?) {
    executor.execute {
      try {
        promise.resolve(block())
      } catch (e: StmtExpectationError) {
        promise.reject("E_EXPECT", e.message, e)
      } catch (e: Exception) {
        promise.reject("E_SQL", e.message ?: e.toString(), e)
      }
    }
  }

  @ReactMethod
  fun query(sql: String, params: ReadableArray?, promise: Promise) = run(promise) {
    val factory = SQLiteDatabase.CursorFactory { _, driver, table, q ->
      if (params != null) for (i in 0 until params.size()) {
        val idx = i + 1
        when (params.getType(i)) {
          ReadableType.Null -> q.bindNull(idx)
          ReadableType.Boolean -> q.bindLong(idx, if (params.getBoolean(i)) 1 else 0)
          ReadableType.Number -> {
            val v = params.getDouble(i)
            if (v == Math.floor(v) && Math.abs(v) < 9.0E15) q.bindLong(idx, v.toLong()) else q.bindDouble(idx, v)
          }
          else -> q.bindString(idx, params.getString(i))
        }
      }
      SQLiteCursor(driver, table, q)
    }
    db.rawQueryWithFactory(factory, sql, null, "").use { toArray(it) }
  }

  @ReactMethod
  fun execute(sql: String, params: ReadableArray?, promise: Promise) = run(promise) {
    val d = db
    d.beginTransaction()
    try {
      val r = exec(d, sql, params)
      d.setTransactionSuccessful()
      r
    } finally {
      d.endTransaction()
    }
  }

  /** stmts: [{sql, params, expect?: 'one'|'some', error?: string}] executed atomically. */
  @ReactMethod
  fun transaction(stmts: ReadableArray, promise: Promise) = run(promise) {
    val d = db
    val out = Arguments.createArray()
    d.beginTransaction()
    try {
      for (i in 0 until stmts.size()) {
        val s = stmts.getMap(i) ?: continue
        val r = exec(d, s.getString("sql")!!, if (s.hasKey("params")) s.getArray("params") else null)
        val expect = if (s.hasKey("expect")) s.getString("expect") else null
        val changes = r.getDouble("changes").toInt()
        if ((expect == "one" && changes != 1) || (expect == "some" && changes < 1)) {
          throw StmtExpectationError(if (s.hasKey("error")) s.getString("error") else "Statement ${i + 1} affected $changes rows")
        }
        out.pushMap(r)
      }
      d.setTransactionSuccessful()
      out
    } finally {
      d.endTransaction()
    }
  }

  class StmtExpectationError(msg: String?) : Exception(msg)

  companion object {
    val executor = Executors.newSingleThreadExecutor()

    /** Executes a write statement inside the caller's transaction (same connection). */
    private fun exec(d: SQLiteDatabase, sql: String, params: ReadableArray?): WritableMap {
      val st = d.compileStatement(sql)
      st.use {
        if (params != null) for (i in 0 until params.size()) {
          val idx = i + 1
          when (params.getType(i)) {
            ReadableType.Null -> st.bindNull(idx)
            ReadableType.Boolean -> st.bindLong(idx, if (params.getBoolean(i)) 1 else 0)
            ReadableType.Number -> {
              val v = params.getDouble(i)
              if (v == Math.floor(v) && Math.abs(v) < 9.0E15) st.bindLong(idx, v.toLong()) else st.bindDouble(idx, v)
            }
            else -> st.bindString(idx, params.getString(i))
          }
        }
        st.executeUpdateDelete()
      }
      val changes = d.rawQuery("SELECT changes(), last_insert_rowid()", null).use {
        it.moveToFirst(); Pair(it.getLong(0), it.getLong(1))
      }
      return Arguments.createMap().apply {
        putDouble("changes", changes.first.toDouble())
        putDouble("insertId", changes.second.toDouble())
      }
    }

    private fun toArray(c: Cursor): WritableArray {
      val arr = Arguments.createArray()
      val cols = c.columnNames
      while (c.moveToNext()) {
        val m = Arguments.createMap()
        for (i in cols.indices) {
          when (c.getType(i)) {
            Cursor.FIELD_TYPE_NULL -> m.putNull(cols[i])
            Cursor.FIELD_TYPE_INTEGER -> m.putDouble(cols[i], c.getLong(i).toDouble())
            Cursor.FIELD_TYPE_FLOAT -> m.putDouble(cols[i], c.getDouble(i))
            else -> m.putString(cols[i], c.getString(i))
          }
        }
        arr.pushMap(m)
      }
      return arr
    }
  }
}
