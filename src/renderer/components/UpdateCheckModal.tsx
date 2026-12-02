import React from 'react';
import { X } from 'lucide-react';
import { UpdateCheckView } from './UpdateCheckView';

// Hộp kiểm tra bản mới mở từ thanh công cụ (bấm vào số phiên bản).
export default function UpdateCheckModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: '#facc15' }}>Kiểm tra bản mới</div>
          <button className="btn" style={{ padding: 4 }} onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <UpdateCheckView autoCheck />
      </div>
    </div>
  );
}
