// Finds photos he took with his iPhone in the last 24 hours and pipes each one, once, to
// food-photos.mjs, where the local model looks for food. Uses Apple's Photos permission (he
// allows it). Nothing is written to disk and nothing here goes online except Apple's own
// download of an iCloud photo. Hidden photos are never fetched.
import CryptoKit
import Foundation
import ImageIO
import Photos
import UniformTypeIdentifiers

let dir = Bundle.main.bundleURL.deletingLastPathComponent()
func log(_ s: String) { FileHandle.standardError.write(Data("\(ISO8601DateFormatter().string(from: Date())) \(s)\n".utf8)) }

let wait = DispatchSemaphore(value: 0)
PHPhotoLibrary.requestAuthorization(for: .readWrite) { _ in wait.signal() }
wait.wait()
guard PHPhotoLibrary.authorizationStatus(for: .readWrite) == .authorized else {
  log("Photos not allowed")
  exit(0)
}

let state = (try? JSONSerialization.jsonObject(with: Data(contentsOf: dir.appendingPathComponent("photos-seen.json")))) as? [String: Any]
let seen = state?["seen"] as? [String: Any] ?? [:]

func uuid(_ s: String) -> String {
  var b = Array(SHA256.hash(data: Data(s.utf8)).prefix(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  return UUID(uuid: (b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15])).uuidString.lowercased()
}

// Only pictures an Apple camera took: no screenshots, chat pictures or GoPro files.
// `taken`: the clock of the phone when he took it. This Mac can be in another time zone.
func jpeg(_ data: Data) -> (img: Data, taken: String?)? {
  guard let src = CGImageSourceCreateWithData(data as CFData, nil),
    let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
    let tiff = props[kCGImagePropertyTIFFDictionary] as? [CFString: Any],
    tiff[kCGImagePropertyTIFFMake] as? String == "Apple",
    let img = CGImageSourceCreateThumbnailAtIndex(src, 0, [
      kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: 1024,
    ] as CFDictionary)
  else { return nil }
  let out = NSMutableData()
  guard let dst = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
  CGImageDestinationAddImage(dst, img, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary) // no place data
  let exif = props[kCGImagePropertyExifDictionary] as? [CFString: Any]
  return CGImageDestinationFinalize(dst) ? (out as Data, exif?[kCGImagePropertyExifDateTimeOriginal] as? String) : nil
}

let find = PHFetchOptions()
find.predicate = NSPredicate(format: "creationDate > %@ AND mediaType = %d", Date(timeIntervalSinceNow: -86400) as NSDate, PHAssetMediaType.image.rawValue)
find.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: true)]
let found = PHAsset.fetchAssets(with: find)

signal(SIGPIPE, SIG_IGN)
let node = Process()
let pipe = Pipe()
node.executableURL = URL(fileURLWithPath: "/opt/homebrew/bin/node")
node.arguments = [dir.appendingPathComponent("food-photos.mjs").path, "run"]
node.standardInput = pipe
do { try node.run() } catch { log("node did not start"); exit(1) }

let day = DateFormatter()
day.locale = Locale(identifier: "en_US_POSIX")
day.dateFormat = "yyyy-MM-dd HH:mm"
let ask = PHImageRequestOptions()
ask.isSynchronous = true
ask.isNetworkAccessAllowed = true
ask.deliveryMode = .highQualityFormat

var new = 0
found.enumerateObjects { asset, _, _ in
  let id = uuid(asset.localIdentifier)
  guard seen[id] == nil, let made = asset.creationDate else { return }
  _ = autoreleasepool {
    PHImageManager.default().requestImageDataAndOrientation(for: asset, options: ask) { data, _, _, _ in
      guard let data, let photo = jpeg(data) else { return }
      // "2027:01:02 01:07:31" becomes "2027-01-02" and "01:07".
      let own = (photo.taken ?? "").split(separator: " ").map(String.init)
      let when = own.count == 2 && own[0].count == 10 && own[1].count >= 5
        ? [own[0].replacingOccurrences(of: ":", with: "-"), String(own[1].prefix(5))]
        : day.string(from: made).split(separator: " ").map(String.init)
      let line: [String: Any] = ["id": id, "ms": Int(made.timeIntervalSince1970 * 1000), "date": when[0], "time": when[1], "image": photo.img.base64EncodedString()]
      guard var json = try? JSONSerialization.data(withJSONObject: line) else { return }
      json.append(10)
      if (try? pipe.fileHandleForWriting.write(contentsOf: json)) != nil { new += 1 }
    }
  }
}
try? pipe.fileHandleForWriting.close()
node.waitUntilExit()
log("\(found.count) photos in 24 h, \(new) new camera photos looked at")
