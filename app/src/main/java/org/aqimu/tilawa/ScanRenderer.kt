package org.aqimu.tilawa

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File

/** WebView invokes this off the main thread. Limit raster memory to a single page. */
internal object ScanRenderer {
    @Synchronized fun image(book: ScanFiles, root: File, page: Int): ByteArrayInputStream? {
        val file = book.ready(root) ?: return null
        return try {
            ParcelFileDescriptor.open(file,ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
                PdfRenderer(descriptor).use { document ->
                    if (book.pageIndex(604) >= document.pageCount) return null
                    document.openPage(book.pageIndex(page)).use { sheet ->
                        val width=1280
                        val height=(sheet.height.toLong()*width/sheet.width).toInt().coerceIn(1,2560)
                        val bitmap=Bitmap.createBitmap(width,height,Bitmap.Config.ARGB_8888)
                        try {
                            bitmap.eraseColor(Color.WHITE)
                            sheet.render(bitmap,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                            val out=ByteArrayOutputStream()
                            if(!bitmap.compress(Bitmap.CompressFormat.JPEG,94,out))return null
                            out.toByteArray().inputStream()
                        } finally { bitmap.recycle() }
                    }
                }
            }
        } catch (_:Exception) { null }
    }
}
