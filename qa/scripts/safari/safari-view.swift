// Opens pages on the Mac's own Safari engine, saves pictures and lists buttons that overlap. macOS 14 or later.
// Build: swiftc -O -o <out> qa/scripts/safari/safari-view.swift
// Run:   <out> <base url> <picture folder> <width> <height> <demo role button text> <light|dark> <path>...
// SAFARI_PROXY=<port> sends everything to a local CONNECT proxy and accepts its self-made certificate (local test servers only).
import Cocoa
import Network
import WebKit

let input = CommandLine.arguments
guard input.count > 7, let width = Double(input[3]), let height = Double(input[4]) else { print("usage: see the top of safari-view.swift"); exit(2) }
let base = input[1], folder = input[2], role = input[5], theme = input[6], paths = Array(input[7...])
let proxy = ProcessInfo.processInfo.environment["SAFARI_PROXY"].flatMap(UInt16.init)

final class LocalCertificate: NSObject, WKNavigationDelegate {
  func webView(_ webView: WKWebView, respondTo challenge: URLAuthenticationChallenge) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
    guard proxy != nil, let trust = challenge.protectionSpace.serverTrust else { return (.performDefaultHandling, nil) }
    return (.useCredential, URLCredential(trust: trust))
  }
}

let check = """
const box = node => { const r = node.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
const name = node => (node.ariaLabel || node.textContent).trim().slice(0, 20);
const floating = node => Boolean(node.closest('.bottom-tabs, .booking-side'));
const nodes = [...document.querySelectorAll('button, a, input, select')]
  .filter(node => node.getClientRects().length && !node.closest('.timeline-lane, .skip-link'));
const overlaps = [];
nodes.forEach((a, i) => nodes.slice(i + 1).forEach(b => {
  if (a.contains(b) || b.contains(a) || floating(a) !== floating(b)) return;
  const A = box(a), B = box(b);
  if (Math.min(A[2], B[2]) - Math.max(A[0], B[0]) > 3 && Math.min(A[3], B[3]) - Math.max(A[1], B[1]) > 3) overlaps.push(name(a) + ' x ' + name(b));
}));
const low = nodes.filter(node => node.localName === 'select' && node.getBoundingClientRect().height < 40).map(node => node.id || name(node));
const heading = document.querySelector('h1')?.textContent;
if (!heading) return 'PAGE DID NOT OPEN';
return JSON.stringify({ heading, sideways: document.documentElement.scrollWidth - innerWidth, overlaps, lowSelects: low });
"""

@MainActor func run() async {
  let setup = WKWebViewConfiguration()
  setup.websiteDataStore = .nonPersistent()
  if let proxy { setup.websiteDataStore.proxyConfigurations = [ProxyConfiguration(httpCONNECTProxy: .hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: proxy)!))] }
  let frame = NSRect(x: 0, y: 0, width: width, height: height), view = WKWebView(frame: frame, configuration: setup), trust = LocalCertificate()
  view.navigationDelegate = trust
  let window = NSWindow(contentRect: frame.offsetBy(dx: -5000, dy: -5000), styleMask: [.borderless], backing: .buffered, defer: false)
  window.contentView = view

  func pause(_ seconds: Double) async { try? await Task.sleep(nanoseconds: UInt64(seconds * 1e9)) }
  func open(_ path: String) async { view.load(URLRequest(url: URL(string: base + path)!)); await pause(3) }
  func script(_ text: String) async -> String { ((try? await view.callAsyncJavaScript(text, contentWorld: .page)) ?? nil).map { "\($0)" } ?? "no answer" }

  await open("/")
  _ = await script("localStorage.setItem('space-hub.theme', '\(theme)');")
  await open("/")
  _ = await script("[...document.querySelectorAll('button')].find(node => node.textContent.includes('\(role)'))?.click();")
  await pause(3)
  for path in paths {
    await open(path)
    print(Int(width), theme, path, await script(check))
    let file = "\(Int(width))-\(theme)-" + (path == "/" ? "home" : path.dropFirst().replacingOccurrences(of: "[^a-zA-Z0-9]+", with: "-", options: .regularExpression)) + ".png"
    if let picture = try? await view.takeSnapshot(configuration: nil), let data = picture.tiffRepresentation,
      let png = NSBitmapImageRep(data: data)?.representation(using: .png, properties: [:]) { try? png.write(to: URL(fileURLWithPath: "\(folder)/\(file)")) }
  }
  _ = await script("[...document.querySelectorAll('button')].find(node => node.textContent.trim() === '나가기')?.click();")
  await pause(1)
  exit(0)
}

NSApplication.shared.setActivationPolicy(.prohibited)
Task { await run() }
NSApplication.shared.run()
