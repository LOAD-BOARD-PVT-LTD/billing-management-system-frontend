const PAYMENT_METHOD_NEPALI_MAP: Record<string, string> = {
  cash: 'नगद',
  'cash payment': 'नगद',
  नगद: 'नगद',
  bank: 'बैंक',
  'bank transfer': 'बैंक',
  बैंक: 'बैंक',
  cheque: 'चेक',
  check: 'चेक',
  चेक: 'चेक',
  esewa: 'ई-सेवा',
  'e-sewa': 'ई-सेवा',
  'ई-सेवा': 'ई-सेवा',
  इसेवा: 'ई-सेवा',
  khalti: 'खल्ती',
  खल्ती: 'खल्ती',
  fonepay: 'फोनपे',
  फोनपे: 'फोनपे',
  connectips: 'कनेक्ट आईपीएस',
  'connect ips': 'कनेक्ट आईपीएस',
  online: 'अनलाइन',
  अनलाइन: 'अनलाइन',
  qr: 'क्यूआर',
  क्यूआर: 'क्यूआर',
};

export function formatReceiptPaymentMethod(paymentMethod?: string | null): string {
  const trimmed = (paymentMethod ?? '').trim();
  if (!trimmed) return 'नगद';
  const mapped = PAYMENT_METHOD_NEPALI_MAP[trimmed.toLocaleLowerCase()];
  return mapped ?? trimmed;
}

const COMMON_ENGLISH_REMARK_NEPALI_MAP: Record<string, string> = {
  cash: 'नगद',
  paid: 'भुक्तानी',
  membership: 'सदस्यता',
  renewal: 'नवीकरण',
  'membership renewal': 'सदस्यता नवीकरण',
  none: '—',
  na: '—',
  'n/a': '—',
  '-': '—',
};

export function formatReceiptRemarks(note?: string | null): string {
  const trimmed = (note ?? '').trim();
  if (!trimmed) return '—';
  const mapped = COMMON_ENGLISH_REMARK_NEPALI_MAP[trimmed.toLocaleLowerCase()];
  return mapped ?? trimmed;
}
