import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CampEvent, CampExpense } from '../types';
import { formatCurrency, formatDate } from './utils';

const MONTH_NAMES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const formatMonthShort = (ym: string) => {
  if (!ym || !ym.includes('-')) return ym;
  const [y, m] = ym.split('-');
  const idx = parseInt(m, 10) - 1;
  return `${MONTH_NAMES[idx] || m}/${y.slice(2)}`;
};

const formatCompactCurrency = (val: number) => {
  if (Math.abs(val) >= 1000) {
    return `R$${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k`;
  }
  return `R$${Math.round(val)}`;
};

const drawRoundedRectPath = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) => {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
};

const drawTopRoundedBar = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) => {
  if (h <= 0 || w <= 0) return;
  const radius = Math.min(r, w / 2, h);
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fill();
};

const createHiDpiCanvas = (width: number, height: number) => {
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  return { canvas, ctx, width, height };
};

const renderCollectionDonutPng = (
  collected: number,
  pending: number,
  expected: number,
  progress: number
): string => {
  const { canvas, ctx, width, height } = createHiDpiCanvas(360, 250);
  const cx = 105;
  const cy = height / 2 + 8;
  const outerR = 74;
  const innerR = 52;
  const safeCollected = Math.max(0, collected);
  const safePending = Math.max(0, pending);
  const total = safeCollected + safePending;
  const ratio = total > 0 ? safeCollected / total : 0;

  // Title
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText('Progresso da Arrecadação', 14, 24);

  // Track ring
  ctx.beginPath();
  ctx.arc(cx, cy, (outerR + innerR) / 2, 0, Math.PI * 2);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = outerR - innerR;
  ctx.stroke();

  // Collected arc
  if (ratio > 0) {
    ctx.beginPath();
    ctx.arc(
      cx,
      cy,
      (outerR + innerR) / 2,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * Math.min(1, ratio)
    );
    ctx.strokeStyle = '#059669';
    ctx.lineWidth = outerR - innerR;
    ctx.lineCap = 'butt';
    ctx.stroke();
  }

  // Center text
  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748B';
  ctx.font = 'bold 10px sans-serif';
  ctx.fillText('META TOTAL', cx, cy - 8);
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 13px monospace';
  ctx.fillText(formatCurrency(expected), cx, cy + 10);
  ctx.fillStyle = '#059669';
  ctx.font = 'bold 11px monospace';
  ctx.fillText(`${progress.toFixed(1)}%`, cx, cy + 26);

  // Right Legend cards
  ctx.textAlign = 'left';
  drawRoundedRectPath(ctx, 200, 62, 148, 58, 10);
  ctx.fillStyle = '#ECFDF5';
  ctx.fill();
  ctx.strokeStyle = '#A7F3D0';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#065F46';
  ctx.font = 'bold 10px sans-serif';
  ctx.fillText('JÁ RECEBIDO', 212, 82);
  ctx.fillStyle = '#047857';
  ctx.font = 'bold 13px monospace';
  ctx.fillText(formatCurrency(collected), 212, 104);

  drawRoundedRectPath(ctx, 200, 134, 148, 58, 10);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#475569';
  ctx.font = 'bold 10px sans-serif';
  ctx.fillText('SALDO A RECEBER', 212, 154);
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 13px monospace';
  ctx.fillText(formatCurrency(pending), 212, 176);

  return canvas.toDataURL('image/png');
};

const renderMonthlyFlowPng = (
  data: { month: string; expected: number; collected: number }[]
): string => {
  const { canvas, ctx, width, height } = createHiDpiCanvas(620, 250);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText('Fluxo de Caixa Mensal (Projetado vs. Recebido)', 14, 24);

  // Legend
  ctx.fillStyle = '#3B82F6';
  ctx.fillRect(width - 175, 14, 10, 10);
  ctx.fillStyle = '#475569';
  ctx.font = '600 11px sans-serif';
  ctx.fillText('Projetado', width - 160, 23);

  ctx.fillStyle = '#059669';
  ctx.fillRect(width - 90, 14, 10, 10);
  ctx.fillStyle = '#475569';
  ctx.fillText('Recebido', width - 75, 23);

  if (data.length === 0) {
    ctx.fillStyle = '#94A3B8';
    ctx.font = '12px sans-serif';
    ctx.fillText('Sem dados mensais disponíveis.', 20, height / 2);
    return canvas.toDataURL('image/png');
  }

  const padL = 56;
  const padR = 16;
  const padT = 44;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxVal = Math.max(
    100,
    ...data.map(d => Math.max(d.expected, d.collected))
  ) * 1.12;

  // Grid & Y labels
  const ticks = 4;
  ctx.font = '10px sans-serif';
  for (let i = 0; i <= ticks; i++) {
    const val = (maxVal / ticks) * i;
    const y = padT + plotH - (val / maxVal) * plotH;
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(width - padR, y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#64748B';
    ctx.textAlign = 'right';
    ctx.fillText(formatCompactCurrency(val), padL - 6, y + 3);
  }

  const stepX = plotW / data.length;
  const barW = Math.min(22, Math.max(6, stepX * 0.56));

  // Bars (Projetado)
  data.forEach((d, idx) => {
    const cx = padL + stepX * idx + stepX / 2;
    const h = Math.max(0, (d.expected / maxVal) * plotH);
    const y = padT + plotH - h;
    ctx.fillStyle = 'rgba(59, 130, 246, 0.85)';
    drawTopRoundedBar(ctx, cx - barW / 2, y, barW, h, 3);
  });

  // Area + Line (Recebido)
  const points = data.map((d, idx) => ({
    x: padL + stepX * idx + stepX / 2,
    y: padT + plotH - (Math.max(0, d.collected) / maxVal) * plotH,
  }));

  if (points.length > 0) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, padT + plotH);
    points.forEach(pt => ctx.lineTo(pt.x, pt.y));
    ctx.lineTo(points[points.length - 1].x, padT + plotH);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
    grad.addColorStop(0, 'rgba(5, 150, 105, 0.24)');
    grad.addColorStop(1, 'rgba(5, 150, 105, 0.02)');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    points.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
    ctx.strokeStyle = '#059669';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  // X labels (every Nth so never crowded)
  const labelEvery = data.length > 14 ? 3 : data.length > 9 ? 2 : 1;
  ctx.fillStyle = '#64748B';
  ctx.font = '600 9.5px sans-serif';
  ctx.textAlign = 'center';
  data.forEach((d, idx) => {
    if (idx % labelEvery === 0 || idx === data.length - 1) {
      const cx = padL + stepX * idx + stepX / 2;
      ctx.fillText(formatMonthShort(d.month), cx, height - 12);
    }
  });

  return canvas.toDataURL('image/png');
};

const renderCumulativeCurvePng = (
  data: {
    month: string;
    receitaAcumuladaPrevista: number;
    caixaAcumuladoRecebido: number;
    custoSitioAcumulado: number;
  }[]
): string => {
  const { canvas, ctx, width, height } = createHiDpiCanvas(960, 260);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText('Curva Acumulada do Projeto: Receita vs. Custos & Saídas', 14, 24);

  // Legend
  const legends = [
    { label: 'Receita Prevista Acum.', color: '#2563EB' },
    { label: 'Caixa Realizado Acum.', color: '#059669' },
    { label: 'Custos & Saídas Acum.', color: '#D97706' },
  ];
  let lx = width - 475;
  ctx.font = '600 11px sans-serif';
  legends.forEach(item => {
    ctx.strokeStyle = item.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(lx, 19);
    ctx.lineTo(lx + 14, 19);
    ctx.stroke();
    ctx.fillStyle = '#475569';
    ctx.textAlign = 'left';
    ctx.fillText(item.label, lx + 18, 23);
    lx += 158;
  });

  if (data.length === 0) {
    ctx.fillStyle = '#94A3B8';
    ctx.font = '12px sans-serif';
    ctx.fillText('Dados insuficientes para projeção acumulada.', 20, height / 2);
    return canvas.toDataURL('image/png');
  }

  const padL = 62;
  const padR = 20;
  const padT = 44;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxVal = Math.max(
    100,
    ...data.map(d =>
      Math.max(d.receitaAcumuladaPrevista, d.caixaAcumuladoRecebido, d.custoSitioAcumulado)
    )
  ) * 1.1;

  for (let i = 0; i <= 4; i++) {
    const val = (maxVal / 4) * i;
    const y = padT + plotH - (val / maxVal) * plotH;
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(width - padR, y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#64748B';
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(formatCompactCurrency(val), padL - 8, y + 3);
  }

  const getX = (idx: number) =>
    data.length === 1 ? padL + plotW / 2 : padL + (plotW / (data.length - 1)) * idx;
  const getY = (val: number) => padT + plotH - (Math.max(0, val) / maxVal) * plotH;

  const drawSeries = (
    key: 'receitaAcumuladaPrevista' | 'caixaAcumuladoRecebido' | 'custoSitioAcumulado',
    color: string,
    dashed = false
  ) => {
    ctx.beginPath();
    data.forEach((d, idx) => {
      const x = getX(idx);
      const y = getY(d[key]);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6;
    ctx.setLineDash(dashed ? [6, 4] : []);
    ctx.stroke();
    ctx.setLineDash([]);
  };

  drawSeries('receitaAcumuladaPrevista', '#2563EB', false);
  drawSeries('caixaAcumuladoRecebido', '#059669', false);
  drawSeries('custoSitioAcumulado', '#D97706', true);

  const labelEvery = data.length > 16 ? 3 : data.length > 10 ? 2 : 1;
  ctx.fillStyle = '#64748B';
  ctx.font = '600 10px sans-serif';
  ctx.textAlign = 'center';
  data.forEach((d, idx) => {
    if (idx % labelEvery === 0 || idx === data.length - 1) {
      ctx.fillText(formatMonthShort(d.month), getX(idx), height - 12);
    }
  });

  return canvas.toDataURL('image/png');
};

const renderComplianceBarsPng = (
  data: { name: string; count: number; color: string }[]
): string => {
  const { canvas, ctx, width } = createHiDpiCanvas(320, 230);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 13.5px sans-serif';
  ctx.fillText('Adimplência dos Titulares', 14, 24);

  const maxCount = Math.max(1, ...data.map(d => d.count));
  const startY = 48;
  const rowH = 42;
  const labelW = 78;
  const barMaxW = width - labelW - 52;

  data.forEach((item, idx) => {
    const y = startY + idx * rowH;
    ctx.fillStyle = '#334155';
    ctx.font = '600 11.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(item.name, 14, y + 15);

    // Track
    drawRoundedRectPath(ctx, labelW, y + 2, barMaxW, 18, 6);
    ctx.fillStyle = '#F1F5F9';
    ctx.fill();

    const w = Math.max(item.count > 0 ? 10 : 0, (item.count / maxCount) * barMaxW);
    if (w > 0) {
      drawRoundedRectPath(ctx, labelW, y + 2, w, 18, 6);
      ctx.fillStyle = item.color;
      ctx.fill();
    }

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(String(item.count), labelW + barMaxW + 10, y + 15);
  });

  return canvas.toDataURL('image/png');
};

const renderProfileDonutPng = (
  ageData: { name: string; value: number; color: string }[],
  totalInscritos: number
): string => {
  const { canvas, ctx, width } = createHiDpiCanvas(320, 230);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 13.5px sans-serif';
  ctx.fillText('Perfil dos Acampers', 14, 24);

  const cx = 92;
  const cy = 126;
  const r = 56;
  const ringW = 20;
  const total = ageData.reduce((acc, d) => acc + d.value, 0);

  if (total === 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = ringW;
    ctx.stroke();
  } else {
    let angle = -Math.PI / 2;
    ageData.forEach(item => {
      if (item.value <= 0) return;
      const slice = (item.value / total) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, angle, angle + slice);
      ctx.strokeStyle = item.color;
      ctx.lineWidth = ringW;
      ctx.stroke();
      angle += slice;
    });
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 18px monospace';
  ctx.fillText(String(totalInscritos), cx, cy + 2);
  ctx.fillStyle = '#64748B';
  ctx.font = 'bold 9px sans-serif';
  ctx.fillText('PESSOAS', cx, cy + 16);

  // Legend
  ctx.textAlign = 'left';
  ageData.forEach((item, idx) => {
    const ly = 78 + idx * 42;
    drawRoundedRectPath(ctx, 182, ly, 124, 34, 8);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = item.color;
    ctx.beginPath();
    ctx.arc(196, ly + 17, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#475569';
    ctx.font = '600 11px sans-serif';
    ctx.fillText(item.name, 207, ly + 21);

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(String(item.value), 296, ly + 21);
    ctx.textAlign = 'left';
  });

  return canvas.toDataURL('image/png');
};

const renderSiteSchedulePng = (
  data: { label: string; pago: number; aPagar: number }[]
): string => {
  const { canvas, ctx, width, height } = createHiDpiCanvas(320, 230);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 13.5px sans-serif';
  ctx.fillText('Cronograma do Sítio', 14, 24);

  // Legend
  ctx.fillStyle = '#059669';
  ctx.fillRect(195, 14, 9, 9);
  ctx.fillStyle = '#475569';
  ctx.font = '600 10px sans-serif';
  ctx.fillText('Pago', 208, 22);
  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(246, 14, 9, 9);
  ctx.fillStyle = '#475569';
  ctx.fillText('A Pagar', 259, 22);

  if (data.length === 0) {
    ctx.fillStyle = '#94A3B8';
    ctx.font = '11px sans-serif';
    ctx.fillText('Sem parcelas cadastradas.', 16, height / 2);
    return canvas.toDataURL('image/png');
  }

  const padL = 44;
  const padR = 12;
  const padT = 44;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxVal = Math.max(100, ...data.map(d => d.pago + d.aPagar)) * 1.15;

  for (let i = 0; i <= 3; i++) {
    const val = (maxVal / 3) * i;
    const y = padT + plotH - (val / maxVal) * plotH;
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(width - padR, y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#64748B';
    ctx.font = '9.5px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(formatCompactCurrency(val), padL - 5, y + 3);
  }

  const stepX = plotW / data.length;
  const barW = Math.min(14, Math.max(5, stepX * 0.62));
  const labelEvery = data.length > 10 ? 2 : 1;

  data.forEach((d, idx) => {
    const cx = padL + stepX * idx + stepX / 2;
    const paidH = (d.pago / maxVal) * plotH;
    const pendingH = (d.aPagar / maxVal) * plotH;
    const base = padT + plotH;

    if (paidH > 0) {
      ctx.fillStyle = '#059669';
      if (pendingH <= 0) {
        drawTopRoundedBar(ctx, cx - barW / 2, base - paidH, barW, paidH, 3);
      } else {
        ctx.fillRect(cx - barW / 2, base - paidH, barW, paidH);
      }
    }
    if (pendingH > 0) {
      ctx.fillStyle = '#F59E0B';
      drawTopRoundedBar(ctx, cx - barW / 2, base - paidH - pendingH, barW, pendingH, 3);
    }

    if (idx % labelEvery === 0 || idx === data.length - 1) {
      ctx.fillStyle = '#64748B';
      ctx.font = '600 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(d.label, cx, height - 10);
    }
  });

  return canvas.toDataURL('image/png');
};

const renderTransportPng = (
  transportData: { name: string; passageiros: number; color: string }[],
  busesNeeded: number,
  onibusCount: number,
  freeBusSeats: number,
  busOccupancyRate: number,
  numCarros: number,
  carroCount: number
): string => {
  const { canvas, ctx, width, height } = createHiDpiCanvas(960, 210);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText('Gestão Logística & Transporte', 14, 24);

  // Left: Bar chart (Passageiros por Modalidade)
  const padL = 44;
  const padT = 50;
  const plotW = 280;
  const plotH = height - padT - 32;
  const maxVal = Math.max(10, ...transportData.map(d => d.passageiros)) * 1.18;

  for (let i = 0; i <= 3; i++) {
    const val = Math.round((maxVal / 3) * i);
    const y = padT + plotH - (val / maxVal) * plotH;
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#64748B';
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(String(val), padL - 6, y + 3);
  }

  transportData.forEach((d, idx) => {
    const cx = padL + (plotW / 2) * idx + plotW / 4;
    const h = (d.passageiros / maxVal) * plotH;
    const y = padT + plotH - h;
    ctx.fillStyle = d.color;
    drawTopRoundedBar(ctx, cx - 26, y, 52, h, 6);

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(String(d.passageiros), cx, y - 6);

    ctx.fillStyle = '#334155';
    ctx.font = '600 11px sans-serif';
    ctx.fillText(d.name, cx, height - 12);
  });

  // Middle: Ocupação da Frota de Ônibus card
  drawRoundedRectPath(ctx, 360, 44, 340, 146, 12);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#1E293B';
  ctx.font = 'bold 12.5px sans-serif';
  ctx.fillText('Ocupação da Frota de Ônibus (46 lugares)', 378, 68);

  drawRoundedRectPath(ctx, 624, 53, 58, 22, 11);
  ctx.fillStyle = '#DBEAFE';
  ctx.fill();
  ctx.fillStyle = '#1E40AF';
  ctx.font = 'bold 11px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`${busOccupancyRate.toFixed(1)}%`, 653, 68);

  // Progress Bar
  drawRoundedRectPath(ctx, 378, 88, 304, 16, 8);
  ctx.fillStyle = '#E2E8F0';
  ctx.fill();
  const fillW = Math.max(8, (Math.min(100, busOccupancyRate) / 100) * 304);
  drawRoundedRectPath(ctx, 378, 88, fillW, 16, 8);
  ctx.fillStyle = '#2563EB';
  ctx.fill();

  const metrics = [
    { label: 'Ocupados', val: String(onibusCount), color: '#0F172A' },
    { label: 'Vagas Livres', val: String(freeBusSeats), color: '#1D4ED8' },
    { label: 'Ônibus (46p)', val: String(busesNeeded), color: '#0F172A' },
  ];
  ctx.textAlign = 'left';
  metrics.forEach((m, idx) => {
    const mx = 378 + idx * 105;
    ctx.fillStyle = '#64748B';
    ctx.font = '600 10.5px sans-serif';
    ctx.fillText(m.label, mx, 134);
    ctx.fillStyle = m.color;
    ctx.font = 'bold 20px monospace';
    ctx.fillText(m.val, mx, 160);
  });

  // Right: Carros Próprios card
  drawRoundedRectPath(ctx, 720, 44, 224, 146, 12);
  ctx.fillStyle = '#ECFDF5';
  ctx.fill();
  ctx.strokeStyle = '#A7F3D0';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 28px monospace';
  ctx.fillText(String(numCarros), 832, 96);
  ctx.fillStyle = '#065F46';
  ctx.font = 'bold 11.5px sans-serif';
  ctx.fillText('CARROS PRÓPRIOS', 832, 118);
  ctx.fillStyle = '#475569';
  ctx.font = '11.5px sans-serif';
  ctx.fillText(`${carroCount} passageiros em`, 832, 144);
  ctx.fillText('veículos particulares', 832, 160);

  return canvas.toDataURL('image/png');
};

export interface IntelligencePdfPayload {
  daysRemaining: number;
  analytics: {
    totalInscritos: number;
    totalTitulares: number;
    breakdown: {
      dependentsCount: number;
      inteira: number;
      meia: number;
      isento: number;
      onibus: number;
      carro: number;
      numCarros: number;
    };
    installmentsCollected: number;
    eventsOnlyNetCash: number;
    yieldsNetCash: number;
    outflowsNetCash: number;
    totalCollected: number;
    totalExpected: number;
    totalPending: number;
    totalOverdueAmount: number;
    overdueInstallmentsCount: number;
    overdueCount: number;
    paidCount: number;
    onTrackCount: number;
    exemptCount: number;
    collectionProgress: number;
    flowChartData: { month: string; collected: number; expected: number; gap: number }[];
    ageData: { name: string; value: number; color: string }[];
    complianceData: { name: string; count: number; color: string }[];
    transportChartData: { name: string; passageiros: number; color: string }[];
  };
  cumulativeProjectionData: {
    month: string;
    receitaAcumuladaPrevista: number;
    caixaAcumuladoRecebido: number;
    custoSitioAcumulado: number;
  }[];
  expensesAnalytics: {
    sortedExpenses: CampExpense[];
    totalToPay: number;
    totalPaid: number;
    totalPending: number;
    paidPercentage: number;
    expenseScheduleChart: { label: string; pago: number; aPagar: number }[];
  };
  eventsAnalytics: {
    sortedEvents: CampEvent[];
  };
  pendingCollections: {
    name: string;
    label: string;
    dueDate: string;
    isOverdue: boolean;
    amount: number;
  }[];
  projectedBalance: number;
  currentCashVsPaid: number;
  busesNeeded: number;
  busOccupancyRate: number;
  freeBusSeats: number;
}

export function exportIntelligencePdf(payload: IntelligencePdfPayload) {
  const {
    daysRemaining,
    analytics,
    cumulativeProjectionData,
    expensesAnalytics,
    eventsAnalytics,
    pendingCollections,
    projectedBalance,
    currentCashVsPaid,
    busesNeeded,
    busOccupancyRate,
    freeBusSeats,
  } = payload;

  const doc = new jsPDF('p', 'mm', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const usableWidth = pageWidth - margin * 2; // 182mm

  const getLastY = () =>
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 40);

  const drawSectionTitle = (title: string, y: number) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(title, margin, y);
    return y + 3;
  };

  const drawCardFrame = (x: number, y: number, w: number, h: number, dark = false) => {
    if (dark) {
      doc.setFillColor(15, 23, 42);
      doc.setDrawColor(30, 41, 59);
    } else {
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(226, 232, 240);
    }
    doc.roundedRect(x, y, w, h, 2.5, 2.5, 'FD');
  };

  // ==================== PAGE 1: EXECUTIVE KPIs + MAIN CHARTS ====================
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('Acampa Central 2028 — Intelligence & Visão Executiva', margin, 11.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Gerado em ${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR')}  ·  Saída: 28/01/2028 (${daysRemaining} dias restantes)`,
    margin,
    19
  );

  // 5 KPI Strip Cards across top of Page 1
  const kpiY = 32;
  const gap = 3;
  const cardW = (usableWidth - gap * 4) / 5;
  const cardH = 26;

  // KPI 1
  drawCardFrame(margin, kpiY, cardW, cardH);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text('Total de Acampers', margin + 3, kpiY + 6);
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(String(analytics.totalInscritos), margin + 3, kpiY + 14.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`${analytics.totalTitulares} tit. · ${analytics.breakdown.dependentsCount} dep.`, margin + 3, kpiY + 21);

  // KPI 2
  const k2x = margin + (cardW + gap);
  drawCardFrame(k2x, kpiY, cardW, cardH);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text('Receita Arrecadada', k2x + 3, kpiY + 6);
  doc.setFontSize(10.5);
  doc.setTextColor(4, 120, 87);
  doc.text(formatCurrency(analytics.totalCollected), k2x + 3, kpiY + 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.4);
  doc.setTextColor(100, 116, 139);
  doc.text(`Meta: ${formatCurrency(analytics.totalExpected)}`, k2x + 3, kpiY + 19.5);
  doc.setTextColor(4, 120, 87);
  doc.text(`${analytics.collectionProgress.toFixed(1)}% concluído`, k2x + 3, kpiY + 23.5);

  // KPI 3
  const k3x = margin + (cardW + gap) * 2;
  drawCardFrame(k3x, kpiY, cardW, cardH);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text('A Receber (Carteira)', k3x + 3, kpiY + 6);
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(formatCurrency(analytics.totalPending), k3x + 3, kpiY + 14);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.4);
  if (analytics.totalOverdueAmount > 0) {
    doc.setTextColor(225, 29, 72);
    doc.text(`Atraso: ${formatCurrency(analytics.totalOverdueAmount)}`, k3x + 3, kpiY + 19.5);
    doc.setFont('helvetica', 'normal');
    doc.text(`${analytics.overdueCount} acampers (${analytics.overdueInstallmentsCount}x)`, k3x + 3, kpiY + 23.5);
  } else {
    doc.setTextColor(5, 150, 105);
    doc.text('R$ 0,00 em atraso', k3x + 3, kpiY + 21);
  }

  // KPI 4
  const k4x = margin + (cardW + gap) * 3;
  drawCardFrame(k4x, kpiY, cardW, cardH);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text('Obrigações do Sítio', k4x + 3, kpiY + 6);
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(formatCurrency(expensesAnalytics.totalPending), k4x + 3, kpiY + 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.4);
  doc.setTextColor(100, 116, 139);
  doc.text(`De ${formatCurrency(expensesAnalytics.totalToPay)}`, k4x + 3, kpiY + 19.5);
  doc.text(`${expensesAnalytics.paidPercentage.toFixed(0)}% pago`, k4x + 3, kpiY + 23.5);

  // KPI 5 (Dark)
  const k5x = margin + (cardW + gap) * 4;
  drawCardFrame(k5x, kpiY, cardW, cardH, true);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(203, 213, 225);
  doc.text('Saldo Projetado', k5x + 3, kpiY + 6);
  doc.setFontSize(10.5);
  if (projectedBalance >= 0) {
    doc.setTextColor(52, 211, 153);
  } else {
    doc.setTextColor(251, 191, 36);
  }
  doc.text(`${projectedBalance >= 0 ? '+' : ''}${formatCurrency(projectedBalance)}`, k5x + 3, kpiY + 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.3);
  doc.setTextColor(148, 163, 184);
  doc.text('Caixa livre atual:', k5x + 3, kpiY + 19.5);
  doc.setTextColor(241, 245, 249);
  doc.text(formatCurrency(currentCashVsPaid), k5x + 3, kpiY + 23.5);

  // Visual Chart Row 1: Donut (left) + Monthly Flow (right)
  const row1Y = kpiY + cardH + 5;
  const donutW = 66;
  const flowW = usableWidth - donutW - 4;
  const row1H = 48;

  const donutPng = renderCollectionDonutPng(
    analytics.totalCollected,
    analytics.totalPending,
    analytics.totalExpected,
    analytics.collectionProgress
  );
  drawCardFrame(margin, row1Y, donutW, row1H);
  doc.addImage(donutPng, 'PNG', margin + 1, row1Y + 1, donutW - 2, row1H - 2);

  const flowPng = renderMonthlyFlowPng(analytics.flowChartData);
  drawCardFrame(margin + donutW + 4, row1Y, flowW, row1H);
  doc.addImage(flowPng, 'PNG', margin + donutW + 5, row1Y + 1, flowW - 2, row1H - 2);

  // Visual Chart Row 2: Cumulative Curve (Full width)
  const row2Y = row1Y + row1H + 5;
  const row2H = 52;
  const cumPng = renderCumulativeCurvePng(cumulativeProjectionData);
  drawCardFrame(margin, row2Y, usableWidth, row2H);
  doc.addImage(cumPng, 'PNG', margin + 1, row2Y + 1, usableWidth - 2, row2H - 2);

  // Visual Chart Row 3: Compliance + Profile + Site Schedule (3 columns)
  const row3Y = row2Y + row2H + 5;
  const col3W = (usableWidth - 6) / 3;
  const row3H = 44;

  const compliancePng = renderComplianceBarsPng(analytics.complianceData);
  drawCardFrame(margin, row3Y, col3W, row3H);
  doc.addImage(compliancePng, 'PNG', margin + 1, row3Y + 1, col3W - 2, row3H - 2);

  const profilePng = renderProfileDonutPng(analytics.ageData, analytics.totalInscritos);
  drawCardFrame(margin + col3W + 3, row3Y, col3W, row3H);
  doc.addImage(profilePng, 'PNG', margin + col3W + 4, row3Y + 1, col3W - 2, row3H - 2);

  const sitePng = renderSiteSchedulePng(expensesAnalytics.expenseScheduleChart);
  drawCardFrame(margin + (col3W + 3) * 2, row3Y, col3W, row3H);
  doc.addImage(sitePng, 'PNG', margin + (col3W + 3) * 2 + 1, row3Y + 1, col3W - 2, row3H - 2);

  // Visual Chart Row 4: Logistics & Transport (Full width)
  const row4Y = row3Y + row3H + 5;
  const row4H = 42;
  const transportPng = renderTransportPng(
    analytics.transportChartData,
    busesNeeded,
    analytics.breakdown.onibus,
    freeBusSeats,
    busOccupancyRate,
    analytics.breakdown.numCarros,
    analytics.breakdown.carro
  );
  drawCardFrame(margin, row4Y, usableWidth, row4H);
  doc.addImage(transportPng, 'PNG', margin + 1, row4Y + 1, usableWidth - 2, row4H - 2);

  // ==================== PAGE 2+: DETAILED ANALYTICAL TABLES ====================
  doc.addPage();
  let tableY = 18;

  tableY = drawSectionTitle('1. Composição Financeira & Indicadores Detalhados', tableY);
  const kpiRows: string[][] = [
    ['Total de Acampers', `${analytics.totalInscritos} inscritos (${analytics.totalTitulares} titulares · ${analytics.breakdown.dependentsCount} dependentes)`],
    ['Receita Arrecadada (Líquida)', `${formatCurrency(analytics.totalCollected)} (${analytics.collectionProgress.toFixed(1)}% da meta de ${formatCurrency(analytics.totalExpected)})`],
    ['  · Parcelas dos Acampers', formatCurrency(analytics.installmentsCollected)],
  ];
  if (analytics.eventsOnlyNetCash !== 0) {
    kpiRows.push(['  · Eventos Realizados', formatCurrency(analytics.eventsOnlyNetCash)]);
  }
  if (analytics.yieldsNetCash !== 0) {
    kpiRows.push(['  · Rendimentos da Conta', `+${formatCurrency(analytics.yieldsNetCash)}`]);
  }
  if (analytics.outflowsNetCash !== 0) {
    kpiRows.push(['  · Saídas / Empréstimos', formatCurrency(analytics.outflowsNetCash)]);
  }
  kpiRows.push(
    ['A Receber (Carteira)', formatCurrency(analytics.totalPending)],
    ['Total em Atraso', `${formatCurrency(analytics.totalOverdueAmount)} (${analytics.overdueCount} titulares · ${analytics.overdueInstallmentsCount} parcelas)`],
    ['Obrigações do Sítio (A Pagar)', `${formatCurrency(expensesAnalytics.totalPending)} restante de ${formatCurrency(expensesAnalytics.totalToPay)} (${expensesAnalytics.paidPercentage.toFixed(0)}% pago)`],
    ['Caixa Livre Atual', formatCurrency(currentCashVsPaid)],
    ['Saldo Projetado Final', `${projectedBalance >= 0 ? '+' : ''}${formatCurrency(projectedBalance)}`],
  );

  autoTable(doc, {
    head: [['Indicador', 'Valor / Situação']],
    body: kpiRows,
    startY: tableY,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [30, 41, 59] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 74 } },
  });

  const ensureSpace = (needed = 32) => {
    const currentY = getLastY() + 9;
    if (currentY + needed > pageHeight - 16) {
      doc.addPage();
      return 18;
    }
    return currentY;
  };

  if (analytics.flowChartData.length > 0) {
    const nextY = drawSectionTitle('2. Fluxo de Caixa Mensal (Entradas Previstas vs. Recebidas)', ensureSpace(45));
    autoTable(doc, {
      head: [['Mês', 'Projetado', 'Recebido', 'Saldo a Receber']],
      body: analytics.flowChartData.map(row => [
        formatMonthShort(row.month),
        formatCurrency(row.expected),
        formatCurrency(row.collected),
        formatCurrency(row.gap),
      ]),
      startY: nextY,
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2.2, textColor: [30, 41, 59] },
      headStyles: { fillColor: [5, 150, 105], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
        3: { halign: 'right' },
      },
    });
  }

  if (eventsAnalytics.sortedEvents.length > 0) {
    const nextY = drawSectionTitle('3. Eventos, Rendimentos & Movimentações de Caixa', ensureSpace(45));
    autoTable(doc, {
      head: [['Descrição', 'Categoria', 'Data', 'Entrada', 'Saída / Custo', 'Líquido']],
      body: eventsAnalytics.sortedEvents.map(ev => [
        ev.name,
        ev.category || 'Outro',
        formatDate(ev.date),
        formatCurrency(ev.grossRevenue),
        ev.totalExpense > 0 ? `-${formatCurrency(ev.totalExpense)}` : '—',
        `${ev.netCash >= 0 ? '+' : ''}${formatCurrency(ev.netCash)}`,
      ]),
      startY: nextY,
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2.2, textColor: [30, 41, 59] },
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: {
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right', fontStyle: 'bold' },
      },
    });
  }

  if (pendingCollections.length > 0) {
    const nextY = drawSectionTitle(`4. Pendências da Semana (${pendingCollections.length})`, ensureSpace(45));
    autoTable(doc, {
      head: [['Acamper', 'Referência', 'Vencimento', 'Situação', 'Valor']],
      body: pendingCollections.map(item => [
        item.name,
        item.label,
        formatDate(item.dueDate),
        item.isOverdue ? 'Em Atraso' : 'A Vencer',
        formatCurrency(item.amount),
      ]),
      startY: nextY,
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2.2, textColor: [30, 41, 59] },
      headStyles: { fillColor: [225, 29, 72], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: { 4: { halign: 'right', fontStyle: 'bold' } },
    });
  }

  if (expensesAnalytics.sortedExpenses.length > 0) {
    const nextY = drawSectionTitle('5. Radar de Vencimentos (Obrigações do Sítio)', ensureSpace(45));
    autoTable(doc, {
      head: [['Parcela', 'Vencimento', 'Valor', 'Status', 'Observação']],
      body: expensesAnalytics.sortedExpenses.map(exp => [
        `#${String(exp.installmentNumber).padStart(2, '0')}`,
        formatDate(exp.dueDate),
        formatCurrency(exp.amount),
        exp.isPaid ? 'Pago' : 'A Pagar',
        exp.observation || '—',
      ]),
      startY: nextY,
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2.2, textColor: [30, 41, 59] },
      headStyles: { fillColor: [217, 119, 6], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: { 2: { halign: 'right', fontStyle: 'bold' } },
    });
  }

  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Central 28 · Relatório Intelligence · Página ${i} de ${totalPages}`,
      pageWidth / 2,
      pageHeight - 8,
      { align: 'center' }
    );
  }

  doc.save(`Relatorio_Intelligence_Acampa2028_${new Date().toLocaleDateString('pt-BR').replace(/\//g, '-')}.pdf`);
}
