import React, { useState, useRef, useEffect, memo, useMemo, useCallback } from 'react';
import { HealthMetric } from '../../types.ts';
import { extractMetricsFromImage } from '../../services/aiCoachService.ts';
import { formatDateVN } from '../../utils/formatters.ts';
import { Database } from '../../services/database.ts';
import { DEFAULT_METRIC_SCALES, METRIC_FIELD_LABELS, METRIC_FIELD_ORDER, MetricFieldKey, MetricScaleModel, normalizeMetricScales, OTHER_METRIC_SCALE_CODE, OTHER_METRIC_SCALE_LABEL } from '../../utils/metricScaleConfig.ts';
import LoadingButton from '../system/LoadingButton.tsx';
import { useBodyScrollLock, useModalStack } from '../system/ModalManager.tsx';

interface MetricFormProps {
  onSave: (metric: Omit<HealthMetric, 'id' | 'userId'>) => void;
  onSaveBulk: (metrics: Omit<HealthMetric, 'id' | 'userId'>[]) => void;
  existingDates?: string[];
  onClose: () => void;
  latestMetrics?: Partial<HealthMetric>;
  targetUserName?: string;
}

const BULK_NUMERIC_FIELDS = [
  'weight', 'bodyFat', 'muscleMass', 'waterPercent', 'boneMinerals',
  'visceralFat', 'energy', 'bioAge', 'balanceIndex',
];

const normalizeBulkDate = (
  value: unknown,
  selectedYear: string,
  currentYear: number,
  now: Date
): string => {
  const fallbackDate = now.toISOString().split('T')[0];
  const dateText = typeof value === 'string' ? value.trim() : '';
  const isoMatch = dateText.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const dayMonthMatch = dateText.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/);

  let year: number;
  let month: number;
  let day: number;
  let hasYear = false;

  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
    hasYear = true;
  } else if (dayMonthMatch) {
    day = Number(dayMonthMatch[1]);
    month = Number(dayMonthMatch[2]);
    hasYear = !!dayMonthMatch[3];
    year = hasYear
      ? Number(dayMonthMatch[3])
      : selectedYear === 'auto' ? currentYear : Number(selectedYear);
    if (year < 100) year += 2000;
  } else {
    return fallbackDate;
  }

  const parsedDate = new Date(year, month - 1, day, 23, 59, 59);
  if (
    !Number.isFinite(parsedDate.getTime()) ||
    parsedDate.getFullYear() !== year ||
    parsedDate.getMonth() !== month - 1 ||
    parsedDate.getDate() !== day
  ) {
    return fallbackDate;
  }

  if (!hasYear && selectedYear === 'auto' && parsedDate > now) year -= 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

const MetricForm: React.FC<MetricFormProps> = ({ onSave, onSaveBulk, existingDates = [], onClose, latestMetrics, targetUserName }) => {
  const modalId = useMemo(() => `metric-form_${Math.random().toString(36).slice(2, 9)}`, []);
  useBodyScrollLock(true);
  useModalStack(modalId, onClose);

  const getTodayISO = () => {
    const now = new Date();
    const offset = now.getTimezoneOffset();
    const localDate = new Date(now.getTime() - (offset * 60 * 1000));
    return localDate.toISOString().split('T')[0];
  };

  const [formData, setFormData] = useState<any>({
    date: getTodayISO(),
    weight: '', bodyFat: '', boneMinerals: '', waterPercent: '', muscleMass: '', energy: '', bioAge: '', visceralFat: '', balanceIndex: ''
  });
  const [metricScaleModels, setMetricScaleModels] = useState<MetricScaleModel[]>(DEFAULT_METRIC_SCALES);
  const [selectedScaleCode, setSelectedScaleCode] = useState(OTHER_METRIC_SCALE_CODE);
  
  const [loadingAI, setLoadingAI] = useState(false);
  const [bulkMode, setBulkMode] = useState(false);
  const bulkModeRef = useRef(false);
  const [bulkPreview, setBulkPreview] = useState<any[]>([]);
  // Refs for each numeric input to enable custom Next button on iOS
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [statusMsg, setStatusMsg] = useState<{ text: string, type: 'success' | 'error' } | null>(null);
  
  const [showYearPicker, setShowYearPicker] = useState(false);
  const [selectedYearAI, setSelectedYearAI] = useState<string>('auto');
  const [pendingBulk, setPendingBulk] = useState(false);
  
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editingData, setEditingData] = useState<any>(null);
  
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let isMounted = true;
    Database.getMetricScaleConfig()
      .then(config => {
        if (!isMounted) return;
        const normalized = normalizeMetricScales(config.metricScales);
        setMetricScaleModels(normalized);
        const defaultCode = config.defaultScaleCode || OTHER_METRIC_SCALE_CODE;
        setSelectedScaleCode(normalized.some(scale => scale.code === defaultCode) ? defaultCode : OTHER_METRIC_SCALE_CODE);
        console.log('[MetricForm] Loaded scale models and group default:', { count: normalized.length, codes: normalized.map(scale => scale.code), defaultScaleCode: defaultCode });
      })
      .catch(error => {
        console.error('[MetricForm] Failed to load scale models; using defaults:', error);
      });
    return () => { isMounted = false; };
  }, []);
  
  const handleRemoveBulkItem = useCallback((idx: number) => {
    setBulkPreview(prev => {
      const updated = prev.filter((_, i) => i !== idx);
      return updated;
    });
    if (editingIdx === idx) {
      setEditingIdx(null);
      setEditingData(null);
    }
  }, [editingIdx]);

  const handleStartEditBulkItem = useCallback((idx: number, item: any) => {
    setEditingIdx(idx);
    setEditingData({ ...item });
  }, []);

  const handleCancelEditBulkItem = useCallback(() => {
    setEditingIdx(null);
    setEditingData(null);
  }, []);

  const handleSaveEditBulkItem = useCallback((idx: number) => {
    if (!editingData) return;
    const cleaned = { ...editingData };
    const numFields = ['weight', 'bodyFat', 'muscleMass', 'waterPercent', 'boneMinerals', 'visceralFat', 'energy', 'bioAge', 'balanceIndex'];
    numFields.forEach(k => {
      if (cleaned[k] !== undefined && cleaned[k] !== null && cleaned[k] !== '') {
        cleaned[k] = Number(cleaned[k]);
      }
    });
    setBulkPreview(prev => {
      const updated = [...prev];
      updated[idx] = cleaned;
      return updated;
    });
    setEditingIdx(null);
    setEditingData(null);
  }, [editingData]);

  const log = (msg: string, type: 'info' | 'ai' | 'error' | 'success' | 'system' = 'info') => {
    if (type === 'error') {
      console.error(`[MetricForm][Vision] ❌ ${msg}`);
    } else {
      console.log(`[MetricForm][Vision] [${type.toUpperCase()}] ${msg}`);
    }
    if (window.debugLog) window.debugLog(`[MetricForm] ${msg}`, type);
  };

  useEffect(() => {
    if (statusMsg) {
      const timer = setTimeout(() => setStatusMsg(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [statusMsg]);

  const handleAIUpload = async (e: React.ChangeEvent<HTMLInputElement>, isBulk: boolean) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.currentTarget.value = '';
    
    const uploadStart = Date.now();
    setLoadingAI(true);
    setBulkMode(isBulk);
    setStatusMsg(null);
    log(`Step 1: Bắt đầu xử lý file "${file.name}" (${Math.round(file.size / 1024)}KB, type=${file.type || 'unknown'}) | Chế độ: ${isBulk ? 'Hàng loạt (Bulk)' : 'Đơn lẻ (Single)'} | Năm chọn: ${selectedYearAI}`, 'system');

    const now = new Date();
    const currentYear = selectedYearAI === 'auto' ? now.getFullYear() : parseInt(selectedYearAI);
    try {
      const imageDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error || new Error('Không thể đọc file ảnh.'));
        reader.onload = () => {
          if (typeof reader.result !== 'string') {
            reject(new Error('File ảnh không có dữ liệu hợp lệ.'));
            return;
          }
          resolve(reader.result);
        };
        reader.readAsDataURL(file);
      });

      log(`Step 2: Đã đọc file thành DataURL (${imageDataUrl.length} chars) sau ${Date.now() - uploadStart}ms. Bắt đầu nén ảnh...`, 'system');
      const compressStart = Date.now();
      const compressedBase64 = await new Promise<string>((resolve, reject) => {
        const img = new Image();
        img.onerror = () => reject(new Error('Không thể giải mã ảnh đã chọn.'));
        img.onload = () => {
          try {
            if (!img.naturalWidth || !img.naturalHeight) {
              throw new Error('Ảnh không có kích thước hợp lệ.');
            }
            const maxWidth = isBulk ? 1800 : 1600;
            const maxHeight = isBulk ? 2400 : 4000;
            const quality = isBulk ? 0.85 : 0.85;
            const scale = Math.min(1, maxWidth / img.naturalWidth, maxHeight / img.naturalHeight);
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Không khởi tạo được bộ xử lý ảnh.');
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const b64 = canvas.toDataURL('image/jpeg', quality).split(',')[1];
            log(`Step 3: Nén ảnh hoàn tất trong ${Date.now() - compressStart}ms | Kích thước gốc: ${img.naturalWidth}x${img.naturalHeight} -> Sau nén: ${canvas.width}x${canvas.height} | Payload base64: ${b64.length} chars (~${Math.round(b64.length * 0.75 / 1024)}KB)`, 'system');
            resolve(b64);
          } catch (error) {
            reject(error);
          }
        };
        img.src = imageDataUrl;
      });

      if (!isBulk) {
        log('Step 4: Chuyển sang gọi extractMetricsFromImage (chế độ đơn lẻ)...', 'ai');
        const extracted = await extractMetricsFromImage(compressedBase64, selectedYearAI);
        if (extracted && Number(extracted.weight) > 0) {
          setFormData(prev => ({
            ...prev,
            ...extracted,
            weight: Number(extracted.weight),
            balanceIndex: extracted.balanceIndex ?? 0,
            date: extracted.date || prev.date
          }));
          log(`Step 5: ✅ Hoàn tất phân tích ảnh đơn trong ${Date.now() - uploadStart}ms!`, 'success');
          setStatusMsg({
            text: `✅ Lucky AI đã trích xuất xong cho ngày ${formatDateVN(extracted.date || '')}!`,
            type: 'success'
          });
        } else {
          log('Step 5: AI đã trả kết quả nhưng không có chỉ số cân nặng hợp lệ trong ảnh đơn.', 'error');
          setStatusMsg({
            text: '⚠️ Lucky AI không tìm thấy chỉ số sức khỏe hợp lệ.',
            type: 'error'
          });
        }
        return;
      }

      setBulkPreview([]);
      const resolvedYear = selectedYearAI !== 'auto' ? selectedYearAI : now.getFullYear().toString();
      const apiStart = Date.now();
      log(`Step 4: Đang gọi POST /api/ai/bulk-extract với selectedYear=${resolvedYear}...`, 'ai');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const res = await fetch('/api/ai/bulk-extract', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          imageBase64: compressedBase64,
          selectedYear: resolvedYear
        })
      });

      const apiDuration = Date.now() - apiStart;
      log(`Step 5: Server phản hồi HTTP ${res.status} (${res.statusText}) sau ${apiDuration}ms`, res.ok ? 'ai' : 'error');

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        console.error('[MetricForm][Vision] ❌ Chi tiết lỗi từ /api/ai/bulk-extract:', errBody);
        throw new Error(errBody.message || `Server trả về lỗi ${res.status}`);
      }

      const rawHeaderCols = res.headers.get('X-AI-Header-Columns');
      if (rawHeaderCols) {
        try {
          console.log('[MetricForm][Vision] 🧭 Thứ tự cột tiêu đề AI nhận diện (trái -> phải):', JSON.parse(decodeURIComponent(rawHeaderCols)));
        } catch {}
      }
      const data: unknown = await res.json();
      console.log('[MetricForm][Vision] 📋 Step 6: Dữ liệu JSON thô từ /api/ai/bulk-extract:', data);
      if (!Array.isArray(data)) {
        throw new Error('AI trả về danh sách bản ghi không đúng định dạng.');
      }
      log(`Step 6: AI đã phản hồi ${data.length} bản ghi thô. Đang lọc và chuẩn hóa...`, 'ai');

      const processedData = data
        .filter((item: any) => item && typeof item === 'object' && Number.isFinite(Number(item.weight)) && Number(item.weight) > 0)
        .map((item: any) => {
          const normalized: Record<string, unknown> = {
            date: normalizeBulkDate(item.date, selectedYearAI, currentYear, now),
            balanceIndex: 0,
          };
          BULK_NUMERIC_FIELDS.forEach(field => {
            const value = item[field];
            if (value !== undefined && value !== null && value !== '' && Number.isFinite(Number(value))) {
              normalized[field] = Number(value);
            }
          });
          return normalized;
        });

      console.log('[MetricForm][Vision] ✅ Step 7: Dữ liệu sau chuẩn hóa:', processedData);

      if (processedData.length > 0) {
        log(`Step 7: ✅ Xử lý thành công ${processedData.length}/${data.length} bản ghi với năm ${selectedYearAI} (tổng thời gian: ${Date.now() - uploadStart}ms).`, 'success');
        setBulkPreview(processedData);
        setStatusMsg({ text: `✅ Đã quét thành công ${processedData.length} bản ghi!`, type: 'success' });
      } else {
        log(`Step 7: AI trả về ${data.length} dòng nhưng không có dòng nào chứa cân nặng (weight > 0) hợp lệ.`, 'error');
        setStatusMsg({ text: '⚠️ Không tìm thấy danh sách chỉ số hợp lệ.', type: 'error' });
      }
    } catch (err: any) {
      const message = err?.message || 'Lỗi không xác định';
      console.error(`[MetricForm][Vision] ❌ Lỗi phân tích ${isBulk ? 'hàng loạt' : 'đơn lẻ'} sau ${Date.now() - uploadStart}ms:`, err);
      log(`Lỗi phân tích ${isBulk ? 'hàng loạt' : 'đơn lẻ'} (sau ${Date.now() - uploadStart}ms): ${message}`, 'error');
      setStatusMsg({
        text: `⚠️ ${isBulk ? 'Lỗi phân tích ảnh hàng loạt' : 'Lỗi phân tích ảnh'}: ${message}`,
        type: 'error'
      });
    } finally {
      setLoadingAI(false);
    }
  };

  const selectedScale = selectedScaleCode === OTHER_METRIC_SCALE_CODE
    ? null
    : metricScaleModels.find(scale => scale.code === selectedScaleCode) || null;

  const metricFields = useMemo(() => {
    const lm = latestMetrics || {};
    const placeholders: Record<MetricFieldKey, string> = {
      weight: lm.weight ? `${lm.weight}` : '65.5',
      bodyFat: lm.bodyFat ? `${lm.bodyFat}` : '20.0',
      muscleMass: lm.muscleMass ? `${lm.muscleMass}` : '45.0',
      balanceIndex: lm.balanceIndex ? `${lm.balanceIndex}` : '80',
      visceralFat: lm.visceralFat ? `${lm.visceralFat}` : '5',
      boneMinerals: lm.boneMinerals ? `${lm.boneMinerals}` : '2.5',
      waterPercent: lm.waterPercent ? `${lm.waterPercent}` : '55.0',
      energy: lm.energy ? `${lm.energy}` : '1500',
      bioAge: lm.bioAge ? `${lm.bioAge}` : '25',
    };
    const order = selectedScale?.order || [...METRIC_FIELD_ORDER];
    return order.map(key => ({ key, label: METRIC_FIELD_LABELS[key], placeholder: placeholders[key] }));
  }, [latestMetrics, selectedScale]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const requiredKeys = metricFields.map(f => f.key);
    const missingFields = metricFields.filter(field => {
      const val = formData[field.key];
      return val === '' || val === null || val === undefined || !Number.isFinite(Number(val)) || Number(val) <= 0;
    });

    if (missingFields.length > 0) {
      // Tự kiểm tra và báo bằng tiếng Việt, không dùng bong bóng validation
      // mặc định của trình duyệt (hiện theo ngôn ngữ trình duyệt, thường là tiếng Anh).
      setStatusMsg({
        text: `Vui lòng nhập đầy đủ chỉ số còn thiếu: ${missingFields.map(field => field.label).join(', ')}.`,
        type: 'error',
      });
      const firstMissingIdx = metricFields.findIndex(field => field.key === missingFields[0].key);
      inputRefs.current[firstMissingIdx]?.focus();
      inputRefs.current[firstMissingIdx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const submissionData = { ...formData };
    requiredKeys.forEach(key => {
      submissionData[key] = Number(formData[key]);
    });

    onSave(submissionData);
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-md z-[100] flex items-start justify-center overflow-y-auto p-3 sm:items-center sm:overflow-visible sm:p-4">
      <div className="bg-white w-full max-w-6xl rounded-3xl shadow-2xl overflow-hidden flex flex-col sm:max-h-[95vh] animate-in zoom-in-95">
        <div className="sticky top-0 z-10 p-4 sm:static sm:p-6 bg-emerald-600 text-white flex justify-between items-center shrink-0">
          <div>
            <h2 className="text-lg sm:text-xl font-bold">Cập nhật chỉ số cơ thể</h2>
            {targetUserName && (
              <p className="mt-1 text-sm font-medium text-emerald-50">Hội viên: <span className="font-black">{targetUserName}</span></p>
            )}
          </div>
          <button onClick={onClose} aria-label="Đóng" className="text-2xl hover:scale-110">&times;</button>
        </div>

        <div className="p-4 sm:p-8 sm:overflow-y-auto overflow-x-hidden space-y-6 no-scrollbar relative">
          {statusMsg && (
            <div className={`p-4 rounded-2xl flex items-center justify-between animate-in slide-in-from-top-4 duration-300 shadow-sm ${statusMsg.type === 'success' ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' : 'bg-rose-50 text-rose-700 border border-rose-100'}`}>
              <div className="flex items-center gap-3">
                <span className="text-lg">{statusMsg.type === 'success' ? '✅' : '⚠️'}</span>
                <span className="text-xs font-black uppercase tracking-tight">{statusMsg.text}</span>
              </div>
              <button onClick={() => setStatusMsg(null)} className="text-lg font-bold opacity-50 hover:opacity-100">&times;</button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <button disabled={loadingAI} onClick={() => { setPendingBulk(false); setBulkMode(false); bulkModeRef.current = false; setShowYearPicker(true); }} className={`p-6 border-2 border-dashed rounded-[2rem] flex flex-col items-center transition-all ${!bulkMode ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200'}`}>
              <span className="text-4xl mb-2">📸</span>
              <span className="font-black text-emerald-800 text-[10px] uppercase tracking-widest">Tải ảnh/Chụp InBody</span>
            </button>
            <button disabled={loadingAI} onClick={() => { setPendingBulk(true); setBulkMode(true); bulkModeRef.current = true; setShowYearPicker(true); }} className={`p-6 border-2 border-dashed rounded-[2rem] flex flex-col items-center transition-all ${bulkMode ? 'border-amber-500 bg-amber-50' : 'border-slate-200'}`}>
              <span className="text-4xl mb-2">📝</span>
              <span className="font-black text-amber-800 text-[10px] uppercase tracking-widest">Quét sổ tay hàng loạt</span>
            </button>
            <input type="file" ref={fileInputRef} className="hidden" accept="image/*" onChange={(e) => handleAIUpload(e, bulkModeRef.current)} />
          </div>

          {showYearPicker && <YearPickerSubModal
            selectedYearAI={selectedYearAI}
            setSelectedYearAI={setSelectedYearAI}
            setShowYearPicker={setShowYearPicker}
            fileInputRef={fileInputRef}
          />}

          {loadingAI && (
            <div className="flex flex-col items-center justify-center p-12 bg-emerald-50 rounded-3xl border border-emerald-100 animate-pulse">
              <div className="w-12 h-12 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin mb-4"></div>
              <span className="text-emerald-700 font-black text-xs uppercase tracking-widest">Lucky AI đang phân tích dữ liệu qua Server...</span>
            </div>
          )}

          {!loadingAI && bulkMode && bulkPreview.length > 0 ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-slate-700">Dữ liệu quét được ({bulkPreview.length} ngày):</h3>
                <button onClick={() => setBulkPreview([])} className="text-[10px] font-black text-rose-500 uppercase">Hủy bỏ</button>
              </div>
              <div className="overflow-x-auto rounded-2xl border border-slate-100 bg-slate-50/50 max-h-[450px] no-scrollbar">
                <table className="w-full text-[10px] text-left min-w-[1000px]">
                  <thead className="sticky top-0 bg-white/90 backdrop-blur-sm shadow-sm">
                    <tr className="text-slate-400 font-black uppercase border-b border-slate-100">
                      <th className="p-4">Ngày</th>
                      <th className="p-4 text-center">Cân nặng (kg)</th>
                      <th className="p-4 text-center">Mỡ cơ thể (%)</th>
                      <th className="p-4 text-center">Lượng cơ (kg)</th>
                      <th className="p-4 text-center">Cân đối</th>
                      <th className="p-4 text-center">Mỡ nội tạng</th>
                      <th className="p-4 text-center">Khoáng chất (kg)</th>
                      <th className="p-4 text-center">Nước (%)</th>
                      <th className="p-4 text-center">Năng Lượng</th>
                      <th className="p-4 text-center">Tuổi sinh học</th>
                      <th className="p-4 text-center">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bulkPreview.map((item, idx) => {
                      const isEditing = editingIdx === idx;
                      const disabled = editingIdx !== null && !isEditing;
                      return (
                      <tr key={idx} className={`transition-colors ${isEditing ? 'bg-amber-50/70' : 'hover:bg-white'}`}>
                        {isEditing ? (
                          <>
                            <td className="p-2">
                              <input type="date" value={editingData?.date || ''} onChange={e => setEditingData({...editingData, date: e.target.value})} className="w-full px-2 py-1.5 bg-white rounded-lg border border-amber-200 outline-none text-[10px] font-bold text-slate-700 focus:ring-2 focus:ring-amber-400" />
                            </td>
                            {['weight','bodyFat','muscleMass','balanceIndex','visceralFat','boneMinerals','waterPercent','energy','bioAge'].map(field => (
                              <td key={field} className="p-2">
                                <input type="number" inputMode="decimal" step="0.1" value={editingData?.[field] ?? ''} onChange={e => setEditingData({...editingData, [field]: e.target.value})} className="w-full px-2 py-1.5 bg-white rounded-lg border border-amber-200 outline-none text-[10px] text-center font-bold focus:ring-2 focus:ring-amber-400" />
                              </td>
                            ))}
                            <td className="p-2 text-center">
                              <div className="flex gap-1 justify-center">
                                <button onClick={() => handleSaveEditBulkItem(idx)} className="px-2.5 py-1.5 bg-amber-500 text-white rounded-lg text-[9px] font-black uppercase tracking-wider hover:bg-amber-600 transition-all">💾 Lưu</button>
                                <button onClick={handleCancelEditBulkItem} className="px-2.5 py-1.5 bg-slate-200 text-slate-500 rounded-lg text-[9px] font-black uppercase tracking-wider hover:bg-slate-300 transition-all">❌</button>
                              </div>
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="p-3 font-bold text-slate-700 whitespace-nowrap">{formatDateVN(item.date)}</td>
                            <td className="p-3 text-center font-black text-emerald-600">{item.weight}</td>
                            <td className="p-3 text-center font-bold text-rose-500">{item.bodyFat}%</td>
                            <td className="p-3 text-center font-bold text-blue-600">{item.muscleMass}</td>
                            <td className="p-3 text-center font-bold text-indigo-600">{item.balanceIndex ?? 0}</td>
                            <td className="p-3 text-center font-bold text-amber-600">{item.visceralFat}</td>
                            <td className="p-3 text-center text-slate-500">{item.boneMinerals}</td>
                            <td className="p-3 text-center text-sky-600">{item.waterPercent}%</td>
                            <td className="p-3 text-center text-slate-500">{item.energy}</td>
                            <td className="p-3 text-center font-bold text-slate-700">{item.bioAge}</td>
                            <td className="p-3 text-center whitespace-nowrap">
                              <div className="flex gap-1 justify-center">
                                <button
                                  onClick={() => handleStartEditBulkItem(idx, item)}
                                  disabled={disabled}
                                  className="px-2.5 py-1.5 bg-emerald-50 text-emerald-600 rounded-lg text-[9px] font-black uppercase tracking-wider hover:bg-emerald-100 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                                >
                                  ✏️ Sửa
                                </button>
                                <button
                                  onClick={() => handleRemoveBulkItem(idx)}
                                  disabled={disabled}
                                  className="px-2.5 py-1.5 bg-rose-50 text-rose-600 rounded-lg text-[9px] font-black uppercase tracking-wider hover:bg-rose-100 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                                >
                                  🗑️
                                </button>
                              </div>
                            </td>
                          </>
                        )}
                      </tr>
                    );})}
                  </tbody>
                </table>
              </div>
              <LoadingButton onClick={() => onSaveBulk(bulkPreview)} variant="primary" size="lg" loadingText="Đang lưu..." className="!w-full">
                Xác nhận lưu {bulkPreview.length} bản ghi
              </LoadingButton>
            </div>
          ) : !loadingAI && (
            <form id="metric-form" onSubmit={handleSubmit} className="space-y-6">
               <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="md:col-span-2 lg:col-span-3 space-y-1">
                  <label className="text-[10px] font-black text-slate-400 uppercase ml-1">Ngày đo lường (Ngày/Tháng/Năm)</label>
                  <div className="relative group overflow-hidden">
                    <div className="w-full px-5 py-4 bg-emerald-50 text-emerald-800 rounded-2xl border-2 border-emerald-100 group-hover:bg-emerald-100 group-hover:border-emerald-300 transition-all flex items-center justify-between shadow-sm pointer-events-none">
                      <span className="text-2xl font-black tracking-tight select-none">{formatDateVN(formData.date)}</span>
                      <span className="text-xl">📅</span>
                    </div>
                    <input 
                      type="date" 
                      value={formData.date} 
                      onChange={e => setFormData({...formData, date: e.target.value})} 
                      className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10"
                    />
                  </div>
                </div>

                <div className="md:col-span-2 lg:col-span-3 space-y-1">
                  <label htmlFor="manual-metric-scale" className="text-[10px] font-black text-slate-400 uppercase ml-1">Loại cân đang sử dụng</label>
                  <select
                    id="manual-metric-scale"
                    data-testid="manual-metric-scale"
                    value={selectedScaleCode}
                    onChange={event => {
                      setSelectedScaleCode(event.target.value);
                      console.log('[MetricForm] Scale model selected:', { code: event.target.value });
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-800 outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value={OTHER_METRIC_SCALE_CODE}>{OTHER_METRIC_SCALE_LABEL}</option>
                    {metricScaleModels.map(scale => <option key={scale.code} value={scale.code}>{scale.code} · {scale.name}</option>)}
                  </select>
                </div>

                {metricFields.map((field, idx) => (
                  <div key={field.key} className="space-y-1">
                    <label className="text-[10px] font-black text-slate-400 uppercase ml-1">{field.label}</label>
                    <input
                      // Dùng text + inputMode decimal thay cho type=number: bàn phím
                      // di động vẫn hiện phím số thập phân, dấu phẩy thập phân kiểu
                      // Việt Nam (2,5) không làm ô bị coi là không hợp lệ và nút
                      // chuyển ô (Next) trên bàn phím không bị mờ, bất kể thứ tự
                      // chỉ số của loại cân đang chọn.
                      type="text" inputMode="decimal"
                      name={field.key}
                      autoComplete="off"
                      placeholder={field.placeholder}
                      value={(formData as any)[field.key]}
                      onChange={e => setFormData({ ...formData, [field.key]: e.target.value.replace(',', '.') })}
                      enterKeyHint={idx === metricFields.length - 1 ? 'done' : 'next'}
                      // Store ref for custom focus handling
                      ref={el => {
                        inputRefs.current[idx] = el;
                      }}
                      onFocus={e => {
                        const el = e.currentTarget;
                        window.setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const nextIdx = idx + 1;
                          if (nextIdx < inputRefs.current.length) {
                            inputRefs.current[nextIdx]?.focus();
                          }
                        }
                      }}
                      className="w-full px-4 py-3 bg-slate-50 rounded-xl outline-none focus:ring-2 focus:ring-emerald-500 font-bold text-sm"
                    />
                  </div>
                ))}
               </div>
               <LoadingButton type="submit" variant="primary" size="lg" loadingText="Đang lưu..." className="!w-full">
                 Lưu kết quả ngay
               </LoadingButton>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

/**
 * YearPicker Sub-Modal
 * Component riêng để tự quản lý ModalStack
 */
interface YearPickerSubModalProps {
  selectedYearAI: string;
  setSelectedYearAI: (v: string) => void;
  setShowYearPicker: (v: boolean) => void;
  fileInputRef: React.RefObject<HTMLInputElement>;
}

const YearPickerSubModal: React.FC<YearPickerSubModalProps> = memo(({
  selectedYearAI,
  setSelectedYearAI,
  setShowYearPicker,
  fileInputRef
}) => {
  const subModalId = useMemo(() => `year-picker_${Math.random().toString(36).slice(2, 9)}`, []);
  useBodyScrollLock(true);
  useModalStack(subModalId, () => setShowYearPicker(false));

  return (
    <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[110] flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
      <div className="bg-white p-6 sm:p-8 rounded-[2.5rem] shadow-2xl w-full max-w-sm max-h-[calc(100dvh-24px)] overflow-y-auto overflow-x-hidden space-y-6 animate-in zoom-in-95 duration-200"
        onClick={e => e.stopPropagation()}
      >
        <div className="text-center space-y-2">
          <h3 className="text-xl font-black text-slate-800">Chọn năm quét dữ liệu</h3>
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Mặc định AI sẽ tự nhận diện năm</p>
        </div>

        <div className="space-y-4">
          <div className="relative">
            <select 
              value={selectedYearAI} 
              onChange={(e) => setSelectedYearAI(e.target.value)}
              className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl px-5 py-4 font-bold text-slate-700 outline-none focus:border-emerald-500 transition-all appearance-none cursor-pointer"
            >
              <option value="auto">Tự nhận diện (Mặc định)</option>
              {[2023, 2024, 2025, 2026, 2027].map(y => (
                <option key={y} value={y.toString()}>Năm {y}</option>
              ))}
            </select>
            <div className="absolute right-5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">▼</div>
          </div>

          <button 
            onClick={() => {
              setShowYearPicker(false);
              fileInputRef.current?.click();
            }}
            className="w-full bg-emerald-600 text-white font-black py-4 rounded-2xl shadow-lg hover:bg-emerald-700 transition-all uppercase tracking-widest"
          >
            Xác nhận & Chọn ảnh
          </button>
          <button 
            onClick={() => setShowYearPicker(false)}
            className="w-full bg-slate-100 text-slate-400 font-bold py-3 rounded-2xl hover:bg-slate-200 transition-all uppercase text-[10px] tracking-widest"
          >
            Hủy bỏ
          </button>
        </div>
      </div>
    </div>
  );
});

YearPickerSubModal.displayName = 'YearPickerSubModal';

export default memo(MetricForm);
