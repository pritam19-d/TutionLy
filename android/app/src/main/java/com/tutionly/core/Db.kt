package com.tutionly.core

import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

/**
 * Single shared SQLite connection used by both the React Native layer (via DbModule)
 * and the native background components (worker, alarm and SMS receivers).
 * The schema itself is owned by the TypeScript migrations (src/database/migrations.ts);
 * native code checks [isReady] before touching application tables.
 */
object Db {
  const val NAME = "tutionly.db"
  @Volatile private var helper: SQLiteOpenHelper? = null

  fun get(context: Context): SQLiteDatabase {
    val h = helper ?: synchronized(this) {
      helper ?: object : SQLiteOpenHelper(context.applicationContext, NAME, null, 1) {
        override fun onConfigure(db: SQLiteDatabase) {
          db.setForeignKeyConstraintsEnabled(true)
          db.enableWriteAheadLogging()
        }
        override fun onCreate(db: SQLiteDatabase) {}
        override fun onUpgrade(db: SQLiteDatabase, oldV: Int, newV: Int) {}
      }.also { helper = it }
    }
    return h.writableDatabase
  }

  fun isReady(db: SQLiteDatabase): Boolean =
    db.rawQuery("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sms_events'", null)
      .use { it.moveToFirst() }

  fun setting(db: SQLiteDatabase, key: String, def: String): String =
    db.rawQuery("SELECT value FROM settings WHERE key=?", arrayOf(key)).use {
      if (it.moveToFirst()) it.getString(0) ?: def else def
    }

  fun setSetting(db: SQLiteDatabase, key: String, value: String) {
    db.execSQL("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", arrayOf(key, value))
  }

  inline fun <T> rows(db: SQLiteDatabase, sql: String, args: Array<String>?, map: (Cursor) -> T): List<T> =
    db.rawQuery(sql, args).use { c ->
      val out = ArrayList<T>()
      while (c.moveToNext()) out.add(map(c))
      out
    }
}
