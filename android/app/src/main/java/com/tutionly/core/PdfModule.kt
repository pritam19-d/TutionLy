package com.tutionly.core

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Renders simple block documents (receipts, reports) to A4 PDF using android.graphics.pdf.
 * spec: {fileName,title,subtitle,meta,blocks:[{t:'heading'|'kv'|'table'|'amount'|'text', ...}],footer}
 */
class PdfModule(ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = "TLPdf"

  private val W = 595; private val H = 842; private val M = 40f
  private val purple = Color.rgb(121, 85, 223)
  private val text = Color.rgb(33, 26, 50)
  private val muted = Color.rgb(130, 122, 145)

  private fun paint(size: Float, color: Int = text, bold: Boolean = false) = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    textSize = size; this.color = color
    typeface = Typeface.create(Typeface.SANS_SERIF, if (bold) Typeface.BOLD else Typeface.NORMAL)
  }

  @ReactMethod
  fun create(specJson: String, promise: Promise) {
    Thread {
      try {
        val spec = JSONObject(specJson)
        val doc = PdfDocument()
        var pageNo = 0
        lateinit var page: PdfDocument.Page
        lateinit var c: Canvas
        var y = 0f
        fun newPage() {
          if (pageNo > 0) doc.finishPage(page)
          pageNo++
          page = doc.startPage(PdfDocument.PageInfo.Builder(W, H, pageNo).create())
          c = page.canvas
          c.drawRect(0f, 0f, W.toFloat(), 86f, Paint().apply { color = purple })
          c.drawText("tution.ly", M, 42f, paint(22f, Color.WHITE, true))
          c.drawText(spec.optString("brand", ""), M, 64f, paint(10f, Color.rgb(227, 217, 255)))
          val t = paint(15f, Color.WHITE, true)
          val title = spec.optString("title")
          c.drawText(title, W - M - t.measureText(title), 42f, t)
          val st = paint(9f, Color.rgb(227, 217, 255)); val sub = spec.optString("subtitle")
          c.drawText(sub, W - M - st.measureText(sub), 62f, st)
          c.drawText("Page $pageNo", W - M - 40f, H - 20f, paint(8f, muted))
          c.drawText(spec.optString("footer", "Generated offline by Tution.ly"), M, H - 20f, paint(8f, muted))
          y = 116f
        }
        fun need(h: Float) { if (y + h > H - 50f) newPage() }
        fun wrap(s: String, p: Paint, maxW: Float): List<String> {
          val out = ArrayList<String>()
          for (para in s.split("\n")) {
            var line = ""
            for (w in para.split(" ")) {
              val cand = if (line.isEmpty()) w else "$line $w"
              if (p.measureText(cand) > maxW && line.isNotEmpty()) { out.add(line); line = w } else line = cand
            }
            out.add(line)
          }
          return out
        }
        fun clip(s: String, p: Paint, maxW: Float): String {
          if (p.measureText(s) <= maxW) return s
          var t = s
          while (t.isNotEmpty() && p.measureText("$t…") > maxW) t = t.dropLast(1)
          return "$t…"
        }
        newPage()
        val blocks = spec.optJSONArray("blocks") ?: JSONArray()
        for (bi in 0 until blocks.length()) {
          val b = blocks.getJSONObject(bi)
          when (b.optString("t")) {
            "heading" -> { need(30f); y += 8f; c.drawText(b.optString("text"), M, y, paint(13f, text, true)); y += 16f }
            "text" -> {
              val p = paint(10f, muted)
              for (l in wrap(b.optString("text"), p, W - 2 * M)) { need(14f); c.drawText(l, M, y, p); y += 14f }
              y += 6f
            }
            "amount" -> {
              need(70f)
              val r = RectF(M, y, W - M, y + 62f)
              c.drawRoundRect(r, 10f, 10f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(243, 238, 255) })
              c.drawText(b.optString("label"), M + 14f, y + 20f, paint(10f, muted))
              c.drawText(b.optString("value"), M + 14f, y + 46f, paint(22f, purple, true))
              val sub = b.optString("sub"); val sp = paint(10f, text, true)
              if (sub.isNotEmpty()) c.drawText(sub, W - M - 14f - sp.measureText(sub), y + 46f, sp)
              y += 76f
            }
            "kv" -> {
              val rows = b.optJSONArray("rows") ?: JSONArray()
              val kp = paint(10f, muted); val vp = paint(10f, text, true)
              for (i in 0 until rows.length()) {
                val row = rows.getJSONArray(i)
                val lines = wrap(row.optString(1), vp, W - 2 * M - 170f)
                need(14f * lines.size + 8f)
                c.drawText(row.optString(0), M, y, kp)
                lines.forEachIndexed { li, l -> c.drawText(l, M + 170f, y + li * 14f, vp) }
                y += 14f * lines.size + 6f
                c.drawLine(M, y - 3f, W - M, y - 3f, Paint().apply { color = Color.rgb(235, 232, 242) })
                y += 4f
              }
            }
            "table" -> {
              val cols = b.getJSONArray("cols"); val widths = b.optJSONArray("widths")
              val n = cols.length(); val total = W - 2 * M
              val ws = FloatArray(n) { (widths?.optDouble(it, 1.0 / n) ?: (1.0 / n)).toFloat() * total }
              val right = BooleanArray(n) { b.optJSONArray("right")?.optBoolean(it, false) ?: false }
              val hp = paint(9f, Color.WHITE, true); val rp = paint(9f, text)
              fun header() {
                need(40f)
                c.drawRect(M, y - 12f, W - M, y + 6f, Paint().apply { color = purple })
                var x = M
                for (i in 0 until n) {
                  val s = clip(cols.optString(i), hp, ws[i] - 8f)
                  c.drawText(s, if (right[i]) x + ws[i] - 4f - hp.measureText(s) else x + 4f, y, hp); x += ws[i]
                }
                y += 20f
              }
              header()
              val rows = b.optJSONArray("rows") ?: JSONArray()
              for (r in 0 until rows.length()) {
                if (y + 16f > H - 50f) { newPage(); header() }
                val row = rows.getJSONArray(r)
                if (r % 2 == 1) c.drawRect(M, y - 11f, W - M, y + 5f, Paint().apply { color = Color.rgb(248, 246, 253) })
                var x = M
                for (i in 0 until n) {
                  val s = clip(row.optString(i), rp, ws[i] - 8f)
                  c.drawText(s, if (right[i]) x + ws[i] - 4f - rp.measureText(s) else x + 4f, y, rp); x += ws[i]
                }
                y += 16f
              }
              y += 10f
            }
            else -> y += 10f
          }
        }
        doc.finishPage(page)
        val dir = File(reactApplicationContext.cacheDir, "exports").apply { mkdirs() }
        val name = spec.optString("fileName", "document").replace(Regex("[^A-Za-z0-9._-]"), "_")
        val f = File(dir, "$name.pdf")
        f.outputStream().use { doc.writeTo(it) }
        doc.close()
        promise.resolve(f.absolutePath)
      } catch (e: Exception) { promise.reject("E_PDF", e.message, e) }
    }.start()
  }

  /** Renders every page of a PDF to PNG files for an in-app preview. */
  @ReactMethod
  fun preview(path: String, promise: Promise) {
    Thread {
      try {
        val out = Arguments.createArray()
        ParcelFileDescriptor.open(File(path), ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
          PdfRenderer(fd).use { r ->
            for (i in 0 until minOf(r.pageCount, 20)) {
              r.openPage(i).use { p ->
                val scale = 2
                val bmp = Bitmap.createBitmap(p.width * scale, p.height * scale, Bitmap.Config.ARGB_8888)
                bmp.eraseColor(Color.WHITE)
                p.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                val f = File(path.removeSuffix(".pdf") + "_p${i + 1}_${System.currentTimeMillis()}.png")
                f.outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
                bmp.recycle()
                out.pushString("file://" + f.absolutePath)
              }
            }
          }
        }
        promise.resolve(out)
      } catch (e: Exception) { promise.reject("E_PDF", e.message, e) }
    }.start()
  }

  /** Removes cached exports/previews (called when the financial session ends). */
  @ReactMethod
  fun clearCache(promise: Promise) {
    File(reactApplicationContext.cacheDir, "exports").listFiles()?.forEach { it.delete() }
    promise.resolve(true)
  }
}
