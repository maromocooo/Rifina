import SwiftUI
import AVFoundation

/// Camera view that reads an ISBN barcode from the back cover.
struct BarcodeScannerView: View {
    var onScan: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var torchOn = false

    var body: some View {
        ZStack {
            CameraPreview(torchOn: torchOn) { code in
                onScan(code)
                dismiss()
            }
            .ignoresSafeArea()

            VStack {
                HStack {
                    Button("閉じる", systemImage: "xmark") { dismiss() }
                    Spacer()
                    Button("ライト", systemImage: torchOn ? "flashlight.on.fill" : "flashlight.off.fill") {
                        torchOn.toggle()
                    }
                }
                .padding()
                Spacer()
                Text("裏表紙のバーコード（ISBN）を枠に合わせてください")
                    .padding()
                    .background(.ultraThinMaterial, in: Capsule())
                    .padding(.bottom, 48)
            }
        }
    }
}

/// UIKit bridge around AVCaptureSession. Not a screen on its own.
struct CameraPreview: UIViewRepresentable {
    var torchOn: Bool
    var onCode: (String) -> Void

    func makeUIView(context: Context) -> UIView { UIView() }
    func updateUIView(_ uiView: UIView, context: Context) {}
}
