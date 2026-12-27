import Foundation
import PDFKit
import AppKit

// usage: render <pdf> <outdir> <maxDim> [firstPage lastPage]
let args = CommandLine.arguments
let url = URL(fileURLWithPath: args[1])
let outDir = args[2]
let maxDim = CGFloat(Double(args[3]) ?? 1600)
guard let doc = PDFDocument(url: url) else { print("cannot open"); exit(1) }
let n = doc.pageCount
let first = args.count > 4 ? Int(args[4])! : 1
let last = args.count > 5 ? min(Int(args[5])!, n) : n
print("pages: \(n)")
try? FileManager.default.createDirectory(atPath: outDir, withIntermediateDirectories: true)
var textOut = ""
for i in (first-1)..<last {
    guard let page = doc.page(at: i) else { continue }
    let box = page.bounds(for: .mediaBox)
    let scale = maxDim / max(box.width, box.height)
    let size = NSSize(width: box.width * scale, height: box.height * scale)
    let img = page.thumbnail(of: size, for: .mediaBox)
    if let tiff = img.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
       let jpg = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.85]) {
        let p = String(format: "%@/p%02d.jpg", outDir, i+1)
        try? jpg.write(to: URL(fileURLWithPath: p))
    }
    let t = page.string ?? ""
    textOut += "\n===== PAGE \(i+1) [\(Int(box.width))x\(Int(box.height))] =====\n" + t + "\n"
}
try? textOut.write(toFile: outDir + "/text.txt", atomically: true, encoding: .utf8)
print("done")
