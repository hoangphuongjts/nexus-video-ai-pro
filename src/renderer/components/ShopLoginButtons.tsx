import React from 'react';

const platforms = { shopee: 'Shopee', tiktok: 'TikTok' } as const;
type Platform = keyof typeof platforms;

export default function ShopLoginButtons({ disabled = false }: { disabled?: boolean }) {
  const api = (window as any).api;
  const [opening, setOpening] = React.useState<Platform>();
  const [status, setStatus] = React.useState('');
  const requestInFlight = React.useRef(false);

  React.useEffect(() => api?.onShopLoginStatus?.(({ platform, status }: { platform: Platform; status: 'ready' }) => {
    if (status === 'ready') setStatus(`Đã đăng nhập ${platforms[platform]}.`);
  }), [api]);

  const login = async (platform: Platform) => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    setOpening(platform);
    setStatus(`Đang mở đăng nhập ${platforms[platform]}…`);
    try {
      const result = await api?.shopLogin?.(platform);
      if (!result?.ok) throw new Error(result?.error || 'Không mở được trang đăng nhập.');
      setStatus((current) => current.startsWith('Đã đăng nhập') ? current :
        platform === 'tiktok'
          ? 'Nếu mã QR không tải, mở menu Đăng nhập TikTok trong cửa sổ và chọn tải lại, dùng số điện thoại/email hoặc mở trình duyệt để đăng nhập bằng Google.'
          : 'Hoàn tất đăng nhập trong cửa sổ Shopee.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Không mở được trang đăng nhập.');
    } finally {
      requestInFlight.current = false;
      setOpening(undefined);
    }
  };

  return (
    <div style={{ marginBottom: 6 }}>
      <div className="grid-2" style={{ gap: 6 }}>
        <button type="button" className="btn" style={{ fontSize: 11.5 }} disabled={disabled || Boolean(opening)} onClick={() => void login('shopee')}>Đăng nhập Shopee</button>
        <button type="button" className="btn" style={{ fontSize: 11.5 }} disabled={disabled || Boolean(opening)} onClick={() => void login('tiktok')}>Đăng nhập TikTok</button>
      </div>
      {status && <div role="status" className="muted" style={{ fontSize: 11, marginTop: 5 }}>{status}</div>}
    </div>
  );
}
