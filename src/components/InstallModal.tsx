/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Share, PlusSquare, Smartphone, X, Download } from 'lucide-react';

interface InstallModalProps {
  open: boolean;
  onClose: () => void;
  isIos: boolean;
  canNativeInstall: boolean;
  onTriggerNativeInstall: () => void;
}

export function InstallModal({
  open,
  onClose,
  isIos,
  canNativeInstall,
  onTriggerNativeInstall,
}: InstallModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="install-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />

        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2 id="install-modal-title" className="text-base font-semibold text-slate-900">
                Thêm vào màn hình chính
              </h2>
              <p className="text-xs text-slate-500">Mở nhanh như ứng dụng riêng</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
            aria-label="Đóng hướng dẫn"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-4 text-sm leading-relaxed text-slate-700">
          {canNativeInstall ? (
            <div className="space-y-3">
              <p>
                Cài <strong>Gia sư ngoại ngữ AI</strong> lên màn hình chính để mở toàn màn hình, giữ ổn định dữ liệu học và thao tác gọn hơn trên điện thoại.
              </p>
              <button
                type="button"
                onClick={onTriggerNativeInstall}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-teal-800 active:scale-[0.99]"
              >
                <Download className="h-4 w-4" />
                <span>Cài đặt ngay</span>
              </button>
            </div>
          ) : isIos ? (
            <div className="space-y-3">
              <p className="text-slate-600">
                Trên iPhone / iPad (Safari), hãy làm theo 2 bước:
              </p>
              <ol className="space-y-2.5 border-y border-slate-100 py-3">
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700">
                    1
                  </span>
                  <span>
                    Bấm biểu tượng <Share className="mx-0.5 inline h-4 w-4 text-teal-700" /> <strong>Chia sẻ</strong> ở thanh dưới của Safari.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700">
                    2
                  </span>
                  <span>
                    Cuộn xuống và chọn <PlusSquare className="mx-0.5 inline h-4 w-4 text-teal-700" /> <strong>Thêm vào MH chính</strong> rồi bấm <strong>Thêm</strong>.
                  </span>
                </li>
              </ol>
              <p className="text-xs leading-relaxed text-slate-600">
                Lưu ý quan trọng trên iOS: app ở màn hình chính có bộ nhớ riêng tách khỏi Safari. Khi dùng bản GitHub Pages độc lập, hãy <strong>thêm vào màn hình chính trước</strong>, rồi mới nhập khóa và tạo hồ sơ bên trong app đó. Định kỳ nên xuất file sao lưu.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <p>
                Trên Chrome / Edge, hãy mở menu trình duyệt (biểu tượng 3 chấm) và chọn <strong>Cài đặt ứng dụng</strong> hoặc <strong>Thêm vào màn hình chính</strong>.
              </p>
              <p className="text-xs text-slate-500">
                Nếu dùng trên iPhone/iPad, mở bằng Safari để thêm vào màn hình chính.
              </p>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-6 flex min-h-[44px] w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
        >
          Đã hiểu
        </button>
      </div>
    </div>
  );
}
