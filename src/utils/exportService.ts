import { strToU8, zipSync } from 'fflate';

export interface StellarTradeRow {
  date: string;
  type: 'BUY' | 'SELL' | 'SWAP';
  action: string;
  amount: string;
  price: string;
  usdc: string;
  pnl: string;
  pnlNum: number;
  source: string;
  category?: string;
  label?: string;
}

export interface StellarPositionRow {
  asset: string;
  issuer: string | null;
  totalBought: number;
  totalSold: number;
  remaining: number;
  avgCost: number;
  currentPrice: number | null;
  currentValue?: number | null;
  priceSource: string | null;
  unrealized: number | null;
  realizedPnL: number;
  openingAmount?: number | null;
  openingCostPerUnit?: number | null;
  category?: string;
  label?: string;
}

export interface StellarDisposalRow {
  date: string;
  asset: string;
  amount: string | number;
  proceeds: number;
  pnl: number;
}

export interface StellarDefiPositionRow {
  asset: string;
  issuer?: string;
  label?: string;
  deposited?: number;
  withdrawn?: number;
  costBasis?: number;
  shares?: number;
  currentPrice?: number;
  currentValue?: number;
  pnl?: number;
  unrealized?: number;
}

export interface StellarExportData {
  address: string;
  period: string;
  totalPnL: number;
  totalRealized: number;
  totalUnrealized: number;
  usdcSpent: number;
  usdcReceived: number;
  netUSDCFlow: number;
  tradeCount: number;
  positionCount: number;
  disposalCount: number;
  rawCount?: number;
  collapsedCount?: number;
  skippedCount?: number;
  noPriceCount?: number;
  winRate?: number;
  bestTrade?: { date: string; asset: string; pnl: number };
  worstTrade?: { date: string; asset: string; pnl: number };
  firstTradeDate?: string;
  lastTradeDate?: string;
  activeDays?: number;
  mostTradedAsset?: string;
  totalPortfolioValue?: number;
  totalCostBasis?: number;
  openPnLPct?: number;
  largestPosition?: { asset: string; issuer: string; remaining: number; currentValue: number };
  trades?: StellarTradeRow[];
  positions?: StellarPositionRow[];
  disposals?: StellarDisposalRow[];
  defiPositions?: StellarDefiPositionRow[];
  autoCostBasis?: Record<
    string,
    {
      amount?: number | null;
      price?: number | null;
      openingAmount?: number | null;
      costPerUnit?: number | null;
    }
  >;
}

interface NormalizedDisposal {
  date: string;
  asset: string;
  amountSold: number;
  proceeds: number;
  apiPnl: number;
}

interface ChartConfig {
  title: string;
  catFormula: string;
  categories: string[];
  series: {
    name: string;
    valFormula: string;
    values: number[];
    colorHex: string;
  }[];
}

function buildZipFromParts(parts: Record<string, Uint8Array>): Uint8Array {
  return zipSync(parts, { level: 6 });
}

function xe(v: string | number | null | undefined): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function colLetter(n: number): string {
  let s = '';
  while (n > 0) {
    s = String.fromCharCode(64 + (((n - 1) % 26) + 1)) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function ref(r: number, c: number): string {
  return `${colLetter(c)}${r}`;
}

function resolveOpeningCostBasis(
  pos: StellarPositionRow,
  autoCostBasis?: StellarExportData['autoCostBasis']
): { openingAmount: number | null; openingCostPerUnit: number | null } {
  const autoKey = `${pos.asset}::${pos.issuer || 'native'}`;
  const autoVal =
    autoCostBasis?.[autoKey] ??
    autoCostBasis?.[`${pos.asset}::native`] ??
    autoCostBasis?.[pos.asset];

  const rawAmt = pos.openingAmount ?? autoVal?.amount ?? autoVal?.openingAmount ?? null;
  const rawCpu = pos.openingCostPerUnit ?? autoVal?.price ?? autoVal?.costPerUnit ?? null;

  const openingAmount = rawAmt != null && Number.isFinite(Number(rawAmt)) ? Number(rawAmt) : null;
  const openingCostPerUnit =
    rawCpu != null && Number.isFinite(Number(rawCpu)) ? Number(rawCpu) : null;

  return { openingAmount, openingCostPerUnit };
}

function parseNumeric(val: string | number | null | undefined): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const cleaned = String(val).replace(/[^0-9.-]/g, '');
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeDisposals(d: StellarExportData): NormalizedDisposal[] {
  if (d.disposals && d.disposals.length > 0) {
    return d.disposals.map(item => ({
      date: item.date || '',
      asset: item.asset || '',
      amountSold: parseNumeric(item.amount),
      proceeds: Number.isFinite(Number(item.proceeds)) ? Number(item.proceeds) : 0,
      apiPnl: Number.isFinite(Number(item.pnl)) ? Number(item.pnl) : 0,
    }));
  }

  const trades = d.trades ?? [];
  return trades
    .filter(t => t.type === 'SELL' || (t.type === 'SWAP' && t.pnlNum !== 0))
    .map(t => {
      const assetMatch = String(t.amount || '').match(/^[\d.,]+\s+(\S+)/);
      return {
        date: t.date || '',
        asset: assetMatch ? assetMatch[1] : '',
        amountSold: parseNumeric(t.amount),
        proceeds: parseNumeric(t.usdc),
        apiPnl: Number.isFinite(Number(t.pnlNum)) ? Number(t.pnlNum) : 0,
      };
    });
}

function makeSST() {
  const list: string[] = [];
  const map: Record<string, number> = {};
  const add = (v: string | number | null | undefined): number => {
    const k = String(v ?? '');
    if (map[k] === undefined) {
      map[k] = list.length;
      list.push(k);
    }
    return map[k];
  };
  const xml = () =>
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
    `count="${list.length}" uniqueCount="${list.length}">\n` +
    list.map(s => `<si><t xml:space="preserve">${xe(s)}</t></si>`).join('\n') +
    `\n</sst>`;
  return { add, xml };
}
type SST = ReturnType<typeof makeSST>;

const sc = (r: number, c: number, v: string | number | null | undefined, sId: number, sst: SST) =>
  `<c r="${ref(r, c)}" t="s" s="${sId}"><v>${sst.add(v)}</v></c>`;

const nc = (r: number, c: number, v: number | null | undefined, sId: number) =>
  v == null || !Number.isFinite(Number(v))
    ? `<c r="${ref(r, c)}" s="${sId}"/>`
    : `<c r="${ref(r, c)}" t="n" s="${sId}"><v>${Number(v)}</v></c>`;

const fc = (r: number, c: number, formula: string, sId: number, cachedVal?: number) =>
  `<c r="${ref(r, c)}" t="n" s="${sId}"><f>${xe(formula)}</f>${
    cachedVal !== undefined && Number.isFinite(cachedVal) ? `<v>${cachedVal}</v>` : ''
  }</c>`;

const row = (r: number, ht: number, cells: string) =>
  `<row r="${r}" ht="${ht}" customHeight="1">${cells}</row>`;

function sheet(
  rowsXml: string,
  colsXml: string,
  merges: string[] = [],
  freezeRow = 0,
  drawingRelId?: string
): string {
  const freeze =
    freezeRow > 0
      ? `<sheetView showGridLines="0" workbookViewId="0"><pane ySplit="${freezeRow}" topLeftCell="A${freezeRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView>`
      : `<sheetView showGridLines="0" workbookViewId="0"/>`;
  const mergesXml =
    merges.length > 0
      ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
      : '';
  const drawingXml = drawingRelId ? `<drawing r:id="${drawingRelId}"/>` : '';

  return [
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"`,
    `           xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`,
    `  <sheetViews>${freeze}</sheetViews>`,
    `  <cols>${colsXml}</cols>`,
    `  <sheetData>${rowsXml}</sheetData>`,
    mergesXml,
    drawingXml,
    `</worksheet>`,
  ]
    .filter(Boolean)
    .join('\n');
}

const S = Object.freeze({
  DEFAULT: 0,
  TITLE: 1,
  SUBTITLE: 2,
  SECTION_BAR: 3,
  TBL_HDR: 4,
  TBL_HDR_RIGHT: 5,
  KPI_LBL: 6,
  KPI_NEUTRAL: 7,
  KPI_GREEN: 8,
  KPI_RED: 9,
  CELL: 10,
  CELL_ALT: 11,
  CELL_BOLD: 12,
  CELL_BOLD_ALT: 13,
  USD: 14,
  USD_ALT: 15,
  PRICE: 16,
  PRICE_ALT: 17,
  QTY: 18,
  QTY_ALT: 19,
  INT: 20,
  INT_ALT: 21,
  PNL_GREEN: 22,
  PNL_RED: 23,
  PNL_GREEN_ALT: 24,
  PNL_RED_ALT: 25,
  PCT_GREEN: 26,
  PCT_RED: 27,
  CALLOUT: 28,
  FORMULA_USD: 29,
  FORMULA_PRICE: 30,
  FORMULA_G: 31,
  FORMULA_R: 32,
  TOTAL_LBL: 33,
  TOTAL_USD: 34,
  TOTAL_GREEN: 35,
  TOTAL_RED: 36,
  TOTAL_QTY: 37,
  EDITABLE_QTY: 38,
  EDITABLE_PRICE: 39,
  LINK_ROW_LBL: 40,
  NOTE: 41,
  BADGE_BUY: 42,
  BADGE_SELL: 43,
  BADGE_SWAP: 44,
  KPI_NEUTRAL_PREC: 45,
  KPI_GREEN_PREC: 46,
  KPI_RED_PREC: 47,
  PNL_GREEN_PREC: 48,
  PNL_RED_PREC: 49,
  PNL_GREEN_ALT_PREC: 50,
  PNL_RED_ALT_PREC: 51,
  USD_PREC: 52,
  USD_ALT_PREC: 53,
  TOTAL_USD_PREC: 54,
  TOTAL_GREEN_PREC: 55,
  TOTAL_RED_PREC: 56,
});

function stylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="6">
    <numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.0000"/>
    <numFmt numFmtId="165" formatCode="&quot;$&quot;#,##0.00"/>
    <numFmt numFmtId="166" formatCode="#,##0.0000"/>
    <numFmt numFmtId="167" formatCode="#,##0"/>
    <numFmt numFmtId="168" formatCode="0.00%"/>
    <numFmt numFmtId="169" formatCode="&quot;$&quot;#,##0.000000"/>
  </numFmts>
  <fonts count="13">
    <font><sz val="10"/><color rgb="FF1E293B"/><name val="Arial"/></font>
    <font><b/><sz val="15"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
    <font><sz val="9"/><color rgb="FF64748B"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FF0F172A"/><name val="Arial"/></font>
    <font><b/><sz val="8.5"/><color rgb="FF64748B"/><name val="Arial"/></font>
    <font><b/><sz val="13"/><color rgb="FF0F172A"/><name val="Arial"/></font>
    <font><b/><sz val="13"/><color rgb="FF059669"/><name val="Arial"/></font>
    <font><b/><sz val="13"/><color rgb="FFDC2626"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FF059669"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FFDC2626"/><name val="Arial"/></font>
    <font><sz val="9.5"/><color rgb="FF92400E"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
    <font><b/><sz val="9"/><color rgb="FF1D4ED8"/><name val="Arial"/></font>
  </fonts>
  <fills count="10">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFBEB"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF2F2"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEFF6FF"/></patternFill></fill>
  </fills>
  <borders count="8">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
    </border>
    <border>
      <bottom style="medium"><color rgb="FFCBD5E1"/></bottom>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
    </border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
    </border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <bottom style="medium"><color rgb="FFCBD5E1"/></bottom>
    </border>
    <border>
      <left style="thin"><color rgb="FFFDE68A"/></left>
      <right style="thin"><color rgb="FFFDE68A"/></right>
      <top style="thin"><color rgb="FFFDE68A"/></top>
      <bottom style="thin"><color rgb="FFFDE68A"/></bottom>
    </border>
    <border>
      <left style="medium"><color rgb="FFF59E0B"/></left>
      <right style="medium"><color rgb="FFF59E0B"/></right>
      <top style="medium"><color rgb="FFF59E0B"/></top>
      <bottom style="medium"><color rgb="FFF59E0B"/></bottom>
    </border>
    <border>
      <top style="medium"><color rgb="FF0F172A"/></top>
      <bottom style="medium"><color rgb="FF0F172A"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="57">
    <xf numFmtId="0"   fontId="0"  fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0"   fontId="1"  fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="0"   fontId="2"  fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="0"   fontId="11" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="0"   fontId="3"  fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1" indent="1"/></xf>
    <xf numFmtId="0"   fontId="3"  fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0"   fontId="4"  fillId="3" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="165" fontId="5"  fillId="5" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="165" fontId="6"  fillId="5" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="165" fontId="7"  fillId="5" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0"   fontId="0"  fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="0"   fontId="0"  fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="0"   fontId="3"  fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="0"   fontId="3"  fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="165" fontId="0"  fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0"  fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0"  fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0"  fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="166" fontId="0"  fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="166" fontId="0"  fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="167" fontId="3"  fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="167" fontId="3"  fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="8"  fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="9"  fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="8"  fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="9"  fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="168" fontId="8"  fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="168" fontId="9"  fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0"   fontId="10" fillId="6" borderId="5" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1" indent="1"/></xf>
    <xf numFmtId="165" fontId="3"  fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="3"  fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="8"  fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="9"  fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0"   fontId="3"  fillId="4" borderId="7" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="165" fontId="3"  fillId="4" borderId="7" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="8"  fillId="4" borderId="7" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="9"  fillId="4" borderId="7" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="166" fontId="3"  fillId="4" borderId="7" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="166" fontId="0"  fillId="6" borderId="6" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0"  fillId="6" borderId="6" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0"   fontId="3"  fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="0"   fontId="2"  fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1" indent="1"/></xf>
    <xf numFmtId="0"   fontId="8"  fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0"   fontId="9"  fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0"   fontId="12" fillId="9" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="169" fontId="5"  fillId="5" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="169" fontId="6"  fillId="5" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="169" fontId="7"  fillId="5" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="169" fontId="8"  fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="169" fontId="9"  fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="169" fontId="8"  fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="169" fontId="9"  fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="169" fontId="0"  fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="169" fontId="0"  fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="169" fontId="3"  fillId="4" borderId="7" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="169" fontId="8"  fillId="4" borderId="7" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="169" fontId="9"  fillId="4" borderId="7" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
}

function isSubCent(val: number): boolean {
  const abs = Math.abs(val);
  return abs > 1e-9 && abs < 0.01;
}

function getUsdCellStyle(val: number, alt: boolean): number {
  if (isSubCent(val)) return alt ? S.USD_PREC : S.USD_ALT_PREC;
  return alt ? S.USD : S.USD_ALT;
}

function getTotalUsdStyle(val: number): number {
  return isSubCent(val) ? S.TOTAL_USD_PREC : S.TOTAL_USD;
}

function getTotalPnlStyle(val: number): number {
  const prec = isSubCent(val);
  if (val > 1e-9) return prec ? S.TOTAL_GREEN_PREC : S.TOTAL_GREEN;
  if (val < -1e-9) return prec ? S.TOTAL_RED_PREC : S.TOTAL_RED;
  return prec ? S.TOTAL_USD_PREC : S.TOTAL_USD;
}

function getPnlCellStyle(val: number, alt: boolean): number {
  const prec = isSubCent(val);
  if (val > 1e-9) {
    if (prec) return alt ? S.PNL_GREEN_PREC : S.PNL_GREEN_ALT_PREC;
    return alt ? S.PNL_GREEN : S.PNL_GREEN_ALT;
  }
  if (val < -1e-9) {
    if (prec) return alt ? S.PNL_RED_PREC : S.PNL_RED_ALT_PREC;
    return alt ? S.PNL_RED : S.PNL_RED_ALT;
  }
  return getUsdCellStyle(val, alt);
}

function buildChartXml(cfg: ChartConfig): string {
  const catPts = cfg.categories
    .map((label, i) => `<c:pt idx="${i}"><c:v>${xe(label)}</c:v></c:pt>`)
    .join('');

  const seriesXml = cfg.series
    .map((s, idx) => {
      const valPts = s.values
        .map((v, i) => `<c:pt idx="${i}"><c:v>${Number.isFinite(v) ? v : 0}</c:v></c:pt>`)
        .join('');
      return `
      <c:ser>
        <c:idx val="${idx}"/>
        <c:order val="${idx}"/>
        <c:tx><c:v>${xe(s.name)}</c:v></c:tx>
        <c:spPr>
          <a:solidFill><a:srgbClr val="${s.colorHex}"/></a:solidFill>
          <a:ln><a:noFill/></a:ln>
        </c:spPr>
        <c:invertIfNegative val="0"/>
        <c:cat>
          <c:strRef>
            <c:f>${xe(cfg.catFormula)}</c:f>
            <c:strCache>
              <c:ptCount val="${cfg.categories.length}"/>
              ${catPts}
            </c:strCache>
          </c:strRef>
        </c:cat>
        <c:val>
          <c:numRef>
            <c:f>${xe(s.valFormula)}</c:f>
            <c:numCache>
              <c:formatCode>$#,##0.00</c:formatCode>
              <c:ptCount val="${s.values.length}"/>
              ${valPts}
            </c:numCache>
          </c:numRef>
        </c:val>
      </c:ser>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"
              xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
              xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <c:roundedCorners val="0"/>
  <c:chart>
    <c:title>
      <c:tx>
        <c:rich>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p>
            <a:pPr><a:defRPr sz="1100" b="1"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill><a:latin typeface="Arial"/></a:defRPr></a:pPr>
            <a:r><a:rPr lang="en-US" sz="1100" b="1"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill><a:latin typeface="Arial"/></a:rPr><a:t>${xe(cfg.title)}</a:t></a:r>
          </a:p>
        </c:rich>
      </c:tx>
      <c:overlay val="0"/>
    </c:title>
    <c:autoTitleDeleted val="0"/>
    <c:plotArea>
      <c:layout/>
      <c:barChart>
        <c:barDir val="col"/>
        <c:grouping val="clustered"/>
        <c:varyColors val="0"/>
        ${seriesXml}
        <c:gapWidth val="85"/>
        <c:axId val="1001"/>
        <c:axId val="1002"/>
      </c:barChart>
      <c:catAx>
        <c:axId val="1001"/>
        <c:scaling><c:orientation val="minMax"/></c:scaling>
        <c:delete val="0"/>
        <c:axPos val="b"/>
        <c:majorTickMark val="none"/>
        <c:minorTickMark val="none"/>
        <c:tickLblPos val="nextTo"/>
        <c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:ln></c:spPr>
        <c:txPr>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p><a:pPr><a:defRPr sz="850"><a:solidFill><a:srgbClr val="64748B"/></a:solidFill><a:latin typeface="Arial"/></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p>
        </c:txPr>
        <c:crossAx val="1002"/>
        <c:crosses val="autoZero"/>
        <c:auto val="1"/>
        <c:lblAlgn val="ctr"/>
        <c:lblOffset val="100"/>
      </c:catAx>
      <c:valAx>
        <c:axId val="1002"/>
        <c:scaling><c:orientation val="minMax"/></c:scaling>
        <c:delete val="0"/>
        <c:axPos val="l"/>
        <c:majorGridlines>
          <c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E2E8F0"/></a:solidFill></a:ln></c:spPr>
        </c:majorGridlines>
        <c:numFmt formatCode="$#,##0.00" sourceLinked="0"/>
        <c:majorTickMark val="none"/>
        <c:minorTickMark val="none"/>
        <c:tickLblPos val="nextTo"/>
        <c:spPr><a:ln><a:noFill/></a:ln></c:spPr>
        <c:txPr>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p><a:pPr><a:defRPr sz="850"><a:solidFill><a:srgbClr val="64748B"/></a:solidFill><a:latin typeface="Arial"/></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p>
        </c:txPr>
        <c:crossAx val="1001"/>
        <c:crosses val="autoZero"/>
        <c:crossBetween val="between"/>
      </c:valAx>
    </c:plotArea>
    <c:legend>
      <c:legendPos val="b"/>
      <c:overlay val="0"/>
      <c:txPr>
        <a:bodyPr/>
        <a:lstStyle/>
        <a:p><a:pPr><a:defRPr sz="850"><a:solidFill><a:srgbClr val="475569"/></a:solidFill><a:latin typeface="Arial"/></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p>
      </c:txPr>
    </c:legend>
    <c:plotVisOnly val="1"/>
    <c:dispBlanksAs val="gap"/>
  </c:chart>
  <c:spPr>
    <a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>
    <a:ln w="9525"><a:solidFill><a:srgbClr val="E2E8F0"/></a:solidFill></a:ln>
  </c:spPr>
</c:chartSpace>`;
}

function buildDrawingXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"
          xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <xdr:twoCellAnchor>
    <xdr:from>
      <xdr:col>3</xdr:col>
      <xdr:colOff>152400</xdr:colOff>
      <xdr:row>11</xdr:row>
      <xdr:rowOff>0</xdr:rowOff>
    </xdr:from>
    <xdr:to>
      <xdr:col>8</xdr:col>
      <xdr:colOff>0</xdr:colOff>
      <xdr:row>20</xdr:row>
      <xdr:rowOff>0</xdr:rowOff>
    </xdr:to>
    <xdr:graphicFrame macro="">
      <xdr:nvGraphicFramePr>
        <xdr:cNvPr id="2" name="PortfolioChart"/>
        <xdr:cNvGraphicFramePr/>
      </xdr:nvGraphicFramePr>
      <xdr:xfrm>
        <a:off x="0" y="0"/>
        <a:ext cx="0" cy="0"/>
      </xdr:xfrm>
      <a:graphic>
        <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">
          <c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"
                   xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
                   r:id="rId1"/>
        </a:graphicData>
      </a:graphic>
    </xdr:graphicFrame>
    <xdr:clientData/>
  </xdr:twoCellAnchor>
</xdr:wsDr>`;
}

function buildSummarySheet(
  d: StellarExportData,
  disposals: NormalizedDisposal[],
  sst: SST
): { xml: string; chartConfig: ChartConfig } {
  let rows = '';
  const merges: string[] = [];
  const generatedAt = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  rows += row(1, 42, sc(1, 1, 'SwiftEx  |  Stellar Portfolio & P&L Report', S.TITLE, sst));
  merges.push('A1:H1');

  rows += row(
    2,
    22,
    sc(
      2,
      1,
      `Wallet: ${d.address}   |   Period: ${d.period}   |   Generated: ${generatedAt}`,
      S.SUBTITLE,
      sst
    )
  );
  merges.push('A2:H2');

  rows += row(3, 10, '');

  rows += row(
    4,
    30,
    sc(
      4,
      1,
      'Note: If you held tokens before this period started, enter opening balances & purchase prices in the highlighted cells on "Cost Basis". Disposals and Adjusted P&L recalculate automatically.',
      S.CALLOUT,
      sst
    )
  );
  merges.push('A4:H4');

  rows += row(5, 10, '');

  const kpiHeaders = [
    'PORTFOLIO VALUE',
    'DEFI VAULTS',
    'TOTAL P&L',
    'REALIZED P&L',
    'UNREALIZED P&L',
    'USDC SPENT',
    'USDC RECEIVED',
    'NET USDC FLOW',
  ];
  rows += row(6, 22, kpiHeaders.map((h, i) => sc(6, i + 1, h, S.KPI_LBL, sst)).join(''));

  const kpiNeutralStyle = (v: number) => (isSubCent(v) ? S.KPI_NEUTRAL_PREC : S.KPI_NEUTRAL);
  const kpiSignedStyle = (v: number) => {
    const prec = isSubCent(v);
    if (v > 1e-9) return prec ? S.KPI_GREEN_PREC : S.KPI_GREEN;
    if (v < -1e-9) return prec ? S.KPI_RED_PREC : S.KPI_RED;
    return prec ? S.KPI_NEUTRAL_PREC : S.KPI_NEUTRAL;
  };

  const defiPositions = d.defiPositions ?? [];
  const defiValue = defiPositions.reduce((sum, v) => sum + Number(v.currentValue ?? 0), 0);
  const defiTotalRow = 3 + Math.max(defiPositions.length, 1);

  const portfolioVal =
    d.totalPortfolioValue ??
    (d.positions ?? []).reduce(
      (sum, p) => sum + (p.currentValue ?? (p.currentPrice ?? 0) * p.remaining),
      0
    );

  const defiKpiCell =
    defiPositions.length > 0
      ? fc(7, 2, `'DeFi Vaults'!H${defiTotalRow}`, kpiNeutralStyle(defiValue), defiValue)
      : nc(7, 2, 0, S.KPI_NEUTRAL);

  rows += row(
    7,
    34,
    nc(7, 1, portfolioVal, kpiNeutralStyle(portfolioVal)) +
      defiKpiCell +
      nc(7, 3, d.totalPnL, kpiSignedStyle(d.totalPnL)) +
      nc(7, 4, d.totalRealized, kpiSignedStyle(d.totalRealized)) +
      nc(7, 5, d.totalUnrealized, kpiSignedStyle(d.totalUnrealized)) +
      nc(7, 6, d.usdcSpent, kpiNeutralStyle(d.usdcSpent)) +
      nc(7, 7, d.usdcReceived, kpiNeutralStyle(d.usdcReceived)) +
      nc(7, 8, d.netUSDCFlow, kpiSignedStyle(d.netUSDCFlow))
  );

  rows += row(8, 12, '');

  const cbPositions = d.positions?.length ?? 0;
  const cbTotalRow = 5 + Math.max(cbPositions, 1);
  const dispTotalRow = 5 + Math.max(disposals.length, 1);

  const cachedAdjRealized = disposals.reduce((sum, disp) => {
    const posObj = d.positions?.find(p => p.asset === disp.asset);
    const cpu = posObj
      ? (resolveOpeningCostBasis(posObj, d.autoCostBasis).openingCostPerUnit ?? 0)
      : 0;
    return sum + (disp.proceeds - disp.amountSold * cpu);
  }, 0);

  const cachedAdjUnrealized = (d.positions ?? []).reduce((sum, pos) => {
    const { openingAmount, openingCostPerUnit } = resolveOpeningCostBasis(pos, d.autoCostBasis);
    if (openingAmount != null && openingCostPerUnit != null) {
      return sum + (pos.remaining * (pos.currentPrice ?? 0) - openingAmount * openingCostPerUnit);
    }
    return sum;
  }, 0);

  rows += row(
    9,
    24,
    sc(9, 1, 'Cost-Basis Adjusted Realized P&L (auto-linked from Disposals)', S.LINK_ROW_LBL, sst) +
      fc(
        9,
        8,
        `'Disposals'!H${dispTotalRow}`,
        cachedAdjRealized >= 0 ? S.FORMULA_G : S.FORMULA_R,
        cachedAdjRealized
      )
  );
  merges.push('A9:G9');

  rows += row(
    10,
    24,
    sc(
      10,
      1,
      'Cost-Basis Adjusted Unrealized P&L (auto-linked from Cost Basis)',
      S.LINK_ROW_LBL,
      sst
    ) +
      fc(
        10,
        8,
        `'Cost Basis'!G${cbTotalRow}`,
        cachedAdjUnrealized >= 0 ? S.FORMULA_G : S.FORMULA_R,
        cachedAdjUnrealized
      )
  );
  merges.push('A10:G10');

  rows += row(11, 14, '');

  rows += row(12, 26, sc(12, 1, 'Activity Overview', S.SECTION_BAR, sst));
  merges.push('A12:C12');

  const stats: [string, number | string, 'int' | 'pct' | 'text'][] = [
    ['Total Trades', d.collapsedCount ?? d.tradeCount ?? 0, 'int'],
    ['Disposal Events (Taxable)', d.disposalCount ?? disposals.length, 'int'],
    ['Win Rate', (d.winRate ?? 0) / 100, 'pct'],
    ['Active Trading Days', d.activeDays ?? 0, 'int'],
    ['Most Traded Asset', d.mostTradedAsset || 'None', 'text'],
    ['Raw On-Chain Trade Legs', d.rawCount ?? d.tradeCount ?? 0, 'int'],
    ['Filtered Scam / Unpriced', (d.skippedCount ?? 0) + (d.noPriceCount ?? 0), 'int'],
  ];

  stats.forEach(([label, val, kind], i) => {
    const r = 13 + i;
    const alt = i % 2 === 0;
    const lblS = alt ? S.CELL : S.CELL_ALT;
    let valCell: string;
    if (kind === 'pct') {
      valCell = nc(r, 3, Number(val), Number(val) >= 0.5 ? S.PCT_GREEN : S.PCT_RED);
    } else if (kind === 'int') {
      valCell = nc(r, 3, Number(val), alt ? S.INT : S.INT_ALT);
    } else {
      valCell = sc(r, 3, String(val), alt ? S.CELL_BOLD : S.CELL_BOLD_ALT, sst);
    }
    rows += row(r, 22, sc(r, 1, label, lblS, sst) + valCell);
    merges.push(`A${r}:B${r}`);
  });

  const lastStatRow = 12 + stats.length;
  rows += row(lastStatRow + 1, 16, '');

  const posHdrRow = lastStatRow + 2;
  rows += row(posHdrRow, 26, sc(posHdrRow, 1, 'Open Positions Breakdown', S.SECTION_BAR, sst));
  merges.push(`A${posHdrRow}:G${posHdrRow}`);

  const posColHdr = posHdrRow + 1;
  const posHdrs: [string, boolean][] = [
    ['Asset', false],
    ['Quantity Held', true],
    ['Avg Cost ($)', true],
    ['Current Price ($)', true],
    ['Current Value ($)', true],
    ['Unrealized P&L ($)', true],
    ['Realized P&L ($)', true],
  ];
  rows += row(
    posColHdr,
    26,
    posHdrs
      .map(([h, isRight], i) => sc(posColHdr, i + 1, h, isRight ? S.TBL_HDR_RIGHT : S.TBL_HDR, sst))
      .join('')
  );

  const positions = d.positions ?? [];
  let sumCurrentVal = 0;
  let sumUnrealized = 0;
  let sumRealized = 0;

  positions.forEach((pos, i) => {
    const r = posColHdr + 1 + i;
    const alt = i % 2 === 0;
    const bg = alt ? S.CELL_BOLD : S.CELL_BOLD_ALT;
    const qtyS = alt ? S.QTY : S.QTY_ALT;
    const priceS = alt ? S.PRICE : S.PRICE_ALT;
    const curVal = pos.currentValue ?? (pos.currentPrice ?? 0) * pos.remaining;
    const unr = pos.unrealized ?? 0;
    const rlz = pos.realizedPnL ?? 0;

    sumCurrentVal += curVal;
    sumUnrealized += unr;
    sumRealized += rlz;

    rows += row(
      r,
      22,
      sc(r, 1, pos.label ? `${pos.asset} (${pos.label})` : pos.asset, bg, sst) +
        nc(r, 2, pos.remaining, qtyS) +
        nc(r, 3, pos.avgCost, priceS) +
        nc(r, 4, pos.currentPrice, priceS) +
        nc(r, 5, curVal, getUsdCellStyle(curVal, alt)) +
        nc(r, 6, unr, getPnlCellStyle(unr, alt)) +
        nc(r, 7, rlz, getPnlCellStyle(rlz, alt))
    );
  });

  if (positions.length === 0) {
    const r = posColHdr + 1;
    rows += row(r, 22, sc(r, 1, 'No open positions in this period', S.CELL, sst));
    merges.push(`A${r}:G${r}`);
  }

  const posDataStart = posColHdr + 1;
  const posDataEnd = posColHdr + Math.max(positions.length, 1);
  const posTotalRow = posDataEnd + 1;

  rows += row(
    posTotalRow,
    24,
    sc(posTotalRow, 1, 'TOTAL', S.TOTAL_LBL, sst) +
      sc(posTotalRow, 2, '', S.TOTAL_LBL, sst) +
      sc(posTotalRow, 3, '', S.TOTAL_LBL, sst) +
      sc(posTotalRow, 4, '', S.TOTAL_LBL, sst) +
      fc(
        posTotalRow,
        5,
        `SUM(E${posDataStart}:E${posDataEnd})`,
        getTotalUsdStyle(sumCurrentVal),
        sumCurrentVal
      ) +
      fc(
        posTotalRow,
        6,
        `SUM(F${posDataStart}:F${posDataEnd})`,
        getTotalPnlStyle(sumUnrealized),
        sumUnrealized
      ) +
      fc(
        posTotalRow,
        7,
        `SUM(G${posDataStart}:G${posDataEnd})`,
        getTotalPnlStyle(sumRealized),
        sumRealized
      )
  );

  let nextSectionRow = posTotalRow + 2;

  if (defiPositions.length > 0) {
    const defiHdrRow = nextSectionRow;
    rows += row(defiHdrRow, 26, sc(defiHdrRow, 1, 'DeFi Vaults Breakdown', S.SECTION_BAR, sst));
    merges.push(`A${defiHdrRow}:H${defiHdrRow}`);

    const defiColHdr = defiHdrRow + 1;
    const defiHdrs: [string, boolean][] = [
      ['Vault', false],
      ['Asset', false],
      ['Deposited ($)', true],
      ['Withdrawn ($)', true],
      ['Cost Basis ($)', true],
      ['Current Value ($)', true],
      ['Yield P&L ($)', true],
      ['ROI %', true],
    ];
    rows += row(
      defiColHdr,
      26,
      defiHdrs
        .map(([h, isRight], i) =>
          sc(defiColHdr, i + 1, h, isRight ? S.TBL_HDR_RIGHT : S.TBL_HDR, sst)
        )
        .join('')
    );

    const dStart = defiColHdr + 1;
    let sumDep = 0;
    let sumWith = 0;
    let sumCb = 0;
    let sumDVal = 0;
    let sumDPnl = 0;

    defiPositions.forEach((v, i) => {
      const r = dStart + i;
      const alt = i % 2 === 0;
      const bg = alt ? S.CELL : S.CELL_ALT;
      const dep = Number(v.deposited || 0);
      const wth = Number(v.withdrawn || 0);
      const cb = Number(v.costBasis ?? dep);
      const val = Number(v.currentValue || 0);
      const pnl = Number(v.pnl ?? v.unrealized ?? 0);
      const roi = cb > 0 ? pnl / cb : 0;

      sumDep += dep;
      sumWith += wth;
      sumCb += cb;
      sumDVal += val;
      sumDPnl += pnl;

      rows += row(
        r,
        22,
        sc(r, 1, v.label || `${v.asset} Vault`, alt ? S.CELL_BOLD : S.CELL_BOLD_ALT, sst) +
          sc(r, 2, v.asset, bg, sst) +
          nc(r, 3, dep, getUsdCellStyle(dep, alt)) +
          nc(r, 4, wth, getUsdCellStyle(wth, alt)) +
          nc(r, 5, cb, getUsdCellStyle(cb, alt)) +
          nc(r, 6, val, getUsdCellStyle(val, alt)) +
          nc(r, 7, pnl, getPnlCellStyle(pnl, alt)) +
          fc(r, 8, `IF(E${r}>0,G${r}/E${r},0)`, roi >= 0 ? S.PCT_GREEN : S.PCT_RED, roi)
      );
    });

    const dEnd = dStart + defiPositions.length - 1;
    const dTotalRow = dEnd + 1;
    const dTotalRoi = sumCb > 0 ? sumDPnl / sumCb : 0;

    rows += row(
      dTotalRow,
      24,
      sc(dTotalRow, 1, 'TOTAL', S.TOTAL_LBL, sst) +
        sc(dTotalRow, 2, '', S.TOTAL_LBL, sst) +
        fc(dTotalRow, 3, `SUM(C${dStart}:C${dEnd})`, getTotalUsdStyle(sumDep), sumDep) +
        fc(dTotalRow, 4, `SUM(D${dStart}:D${dEnd})`, getTotalUsdStyle(sumWith), sumWith) +
        fc(dTotalRow, 5, `SUM(E${dStart}:E${dEnd})`, getTotalUsdStyle(sumCb), sumCb) +
        fc(dTotalRow, 6, `SUM(F${dStart}:F${dEnd})`, getTotalUsdStyle(sumDVal), sumDVal) +
        fc(dTotalRow, 7, `SUM(G${dStart}:G${dEnd})`, getTotalPnlStyle(sumDPnl), sumDPnl) +
        fc(
          dTotalRow,
          8,
          `IF(E${dTotalRow}>0,G${dTotalRow}/E${dTotalRow},0)`,
          dTotalRoi >= 0 ? S.PCT_GREEN : S.PCT_RED,
          dTotalRoi
        )
    );

    nextSectionRow = dTotalRow + 2;
  }

  const guideStart = nextSectionRow;
  rows += row(guideStart, 26, sc(guideStart, 1, 'How to Read This Report', S.SECTION_BAR, sst));
  merges.push(`A${guideStart}:H${guideStart}`);

  const guideLines = [
    'Realized P&L: Profit or loss locked in from completed sells and swaps during this period.',
    'Unrealized P&L: Paper profit or loss on tokens still held based on current market prices.',
    'Cost Basis Sheet: Edit the yellow cells if you owned tokens before the selected start date.',
    'Disposals Sheet: Tax-ready breakdown of every sell event, auto-linked to Cost Basis.',
  ];

  guideLines.forEach((line, idx) => {
    const r = guideStart + 1 + idx;
    rows += row(r, 20, sc(r, 1, line, S.NOTE, sst));
    merges.push(`A${r}:H${r}`);
  });

  const cols = [
    `<col min="1" max="1" width="28" customWidth="1"/>`,
    `<col min="2" max="2" width="16" customWidth="1"/>`,
    `<col min="3" max="3" width="16" customWidth="1"/>`,
    `<col min="4" max="4" width="17" customWidth="1"/>`,
    `<col min="5" max="5" width="18" customWidth="1"/>`,
    `<col min="6" max="6" width="18" customWidth="1"/>`,
    `<col min="7" max="7" width="18" customWidth="1"/>`,
    `<col min="8" max="8" width="18" customWidth="1"/>`,
  ].join('');

  let chartConfig: ChartConfig;
  if (positions.length > 0) {
    const chartCount = Math.min(positions.length, 8);
    const chartEndRow = posDataStart + chartCount - 1;
    const chartSlice = positions.slice(0, chartCount);
    chartConfig = {
      title: 'Position P&L Breakdown (USD)',
      catFormula: `Summary!$A$${posDataStart}:$A$${chartEndRow}`,
      categories: chartSlice.map(p => p.asset),
      series: [
        {
          name: 'Unrealized P&L',
          valFormula: `Summary!$F$${posDataStart}:$F$${chartEndRow}`,
          values: chartSlice.map(p => Number(p.unrealized ?? 0)),
          colorHex: '165AF6',
        },
        {
          name: 'Realized P&L',
          valFormula: `Summary!$G$${posDataStart}:$G$${chartEndRow}`,
          values: chartSlice.map(p => Number(p.realizedPnL ?? 0)),
          colorHex: '10B981',
        },
      ],
    };
  } else {
    chartConfig = {
      title: 'Portfolio P&L & Cashflow (USD)',
      catFormula: 'Summary!$C$6:$H$6',
      categories: ['Total P&L', 'Realized', 'Unrealized', 'Spent', 'Received', 'Net Flow'],
      series: [
        {
          name: 'Amount (USD)',
          valFormula: 'Summary!$C$7:$H$7',
          values: [
            d.totalPnL,
            d.totalRealized,
            d.totalUnrealized,
            d.usdcSpent,
            d.usdcReceived,
            d.netUSDCFlow,
          ],
          colorHex: '165AF6',
        },
      ],
    };
  }

  return {
    xml: sheet(rows, cols, merges, 0, 'rId1'),
    chartConfig,
  };
}

function buildCostBasisSheet(d: StellarExportData, sst: SST): string {
  let rows = '';
  const merges: string[] = [];

  rows += row(1, 40, sc(1, 1, 'Cost Basis  |  Opening Balances (Editable)', S.TITLE, sst));
  merges.push('A1:G1');

  rows += row(
    2,
    34,
    sc(
      2,
      1,
      'INSTRUCTIONS: For assets held BEFORE this report period, enter opening quantity (Column D) and purchase price in USD (Column E). Leave blank if bought within this period. Summary & Disposals update automatically.',
      S.CALLOUT,
      sst
    )
  );
  merges.push('A2:G2');

  rows += row(3, 10, '');

  const hdrs: [string, boolean][] = [
    ['Asset', false],
    ['Issuer', false],
    ['Current Holdings\n(Wallet Qty)', true],
    ['Opening Quantity\n(Edit Here)', true],
    ['Cost Per Unit ($)\n(Edit Here)', true],
    ['Opening Cost\nBasis ($)', true],
    ['Adjusted Unrealized\nP&L ($)', true],
  ];
  rows += row(
    4,
    34,
    hdrs
      .map(([h, isRight], i) => sc(4, i + 1, h, isRight ? S.TBL_HDR_RIGHT : S.TBL_HDR, sst))
      .join('')
  );

  const positions = d.positions ?? [];
  const dataStart = 5;
  let totalOpeningCost = 0;
  let totalUnrealizedCostBasis = 0;

  positions.forEach((pos, i) => {
    const r = dataStart + i;
    const alt = i % 2 === 0;
    const { openingAmount: openingAmountVal, openingCostPerUnit: openingCostVal } =
      resolveOpeningCostBasis(pos, d.autoCostBasis);
    const openingTotalVal =
      openingAmountVal !== null && openingCostVal !== null ? openingAmountVal * openingCostVal : 0;
    const currentPriceVal = pos.currentPrice ?? 0;

    totalOpeningCost += openingTotalVal;
    const cachedUnrealized =
      openingAmountVal !== null && openingCostVal !== null
        ? pos.remaining * currentPriceVal - openingTotalVal
        : 0;
    totalUnrealizedCostBasis += cachedUnrealized;

    const unrealFormula = `IF(AND(D${r}<>"",E${r}<>""),IFERROR(C${r}*${currentPriceVal.toFixed(6)}-D${r}*E${r},0),0)`;

    rows += row(
      r,
      22,
      sc(r, 1, pos.asset, alt ? S.CELL_BOLD : S.CELL_BOLD_ALT, sst) +
        sc(
          r,
          2,
          pos.issuer ? `${pos.issuer.slice(0, 8)}...${pos.issuer.slice(-6)}` : 'Native XLM',
          alt ? S.CELL : S.CELL_ALT,
          sst
        ) +
        nc(r, 3, pos.remaining, alt ? S.QTY : S.QTY_ALT) +
        nc(r, 4, openingAmountVal, S.EDITABLE_QTY) +
        nc(r, 5, openingCostVal, S.EDITABLE_PRICE) +
        fc(r, 6, `IFERROR(D${r}*E${r},0)`, S.FORMULA_USD, openingTotalVal) +
        fc(
          r,
          7,
          unrealFormula,
          cachedUnrealized > 1e-9
            ? S.FORMULA_G
            : cachedUnrealized < -1e-9
              ? S.FORMULA_R
              : S.FORMULA_USD,
          cachedUnrealized
        )
    );
  });

  if (positions.length === 0) {
    rows += row(
      dataStart,
      22,
      sc(dataStart, 1, 'No open positions available', S.CELL, sst) +
        sc(dataStart, 2, '', S.CELL, sst) +
        nc(dataStart, 3, 0, S.QTY) +
        nc(dataStart, 4, null, S.EDITABLE_QTY) +
        nc(dataStart, 5, null, S.EDITABLE_PRICE) +
        fc(dataStart, 6, `IFERROR(D${dataStart}*E${dataStart},0)`, S.FORMULA_USD, 0) +
        fc(dataStart, 7, '0', S.FORMULA_USD, 0)
    );
  }

  const dataEnd = dataStart + Math.max(positions.length, 1) - 1;
  const totalRow = dataEnd + 1;
  rows += row(
    totalRow,
    24,
    sc(totalRow, 1, 'TOTAL', S.TOTAL_LBL, sst) +
      sc(totalRow, 2, '', S.TOTAL_LBL, sst) +
      sc(totalRow, 3, '', S.TOTAL_LBL, sst) +
      sc(totalRow, 4, '', S.TOTAL_LBL, sst) +
      sc(totalRow, 5, '', S.TOTAL_LBL, sst) +
      fc(totalRow, 6, `SUM(F${dataStart}:F${dataEnd})`, S.TOTAL_USD, totalOpeningCost) +
      fc(
        totalRow,
        7,
        `SUM(G${dataStart}:G${dataEnd})`,
        totalUnrealizedCostBasis >= 0.005
          ? S.TOTAL_GREEN
          : totalUnrealizedCostBasis <= -0.005
            ? S.TOTAL_RED
            : S.TOTAL_USD,
        totalUnrealizedCostBasis
      )
  );

  const noteRow = totalRow + 2;
  rows += row(
    noteRow,
    22,
    sc(
      noteRow,
      1,
      'Only Columns D & E (yellow) are for manual input. Disposals pulls Cost Per Unit via VLOOKUP on Asset (Col A -> Col E).',
      S.NOTE,
      sst
    )
  );
  merges.push(`A${noteRow}:G${noteRow}`);

  const cols = [
    `<col min="1" max="1" width="16" customWidth="1"/>`,
    `<col min="2" max="2" width="24" customWidth="1"/>`,
    `<col min="3" max="3" width="18" customWidth="1"/>`,
    `<col min="4" max="4" width="20" customWidth="1"/>`,
    `<col min="5" max="5" width="20" customWidth="1"/>`,
    `<col min="6" max="6" width="20" customWidth="1"/>`,
    `<col min="7" max="7" width="22" customWidth="1"/>`,
  ].join('');

  return sheet(rows, cols, merges, 4);
}

function buildDisposalsSheet(
  d: StellarExportData,
  disposals: NormalizedDisposal[],
  sst: SST
): string {
  let rows = '';
  const merges: string[] = [];

  rows += row(1, 40, sc(1, 1, 'Disposals  |  Tax-Ready Realized Gains & Losses', S.TITLE, sst));
  merges.push('A1:H1');

  rows += row(
    2,
    30,
    sc(
      2,
      1,
      'Cost Per Unit (Column F) pulls automatically from the "Cost Basis" sheet via VLOOKUP. Update the yellow cells on Cost Basis to adjust all realized gains here.',
      S.CALLOUT,
      sst
    )
  );
  merges.push('A2:H2');

  rows += row(3, 10, '');

  const hdrs: [string, boolean][] = [
    ['Date', false],
    ['Asset', false],
    ['Amount Sold', true],
    ['Proceeds ($)', true],
    ['Reported P&L ($)', true],
    ['Cost Per Unit ($)\n(from Cost Basis)', true],
    ['Cost Basis ($)', true],
    ['Adjusted P&L ($)', true],
  ];
  rows += row(
    4,
    34,
    hdrs
      .map(([h, isRight], i) => sc(4, i + 1, h, isRight ? S.TBL_HDR_RIGHT : S.TBL_HDR, sst))
      .join('')
  );

  const cbLookupRange = `'Cost Basis'!$A:$E`;
  const dataStart = 5;

  let sumAmountSold = 0;
  let sumProceeds = 0;
  let sumApiPnl = 0;
  let sumCostBasis = 0;
  let sumAdjPnl = 0;

  disposals.forEach((disp, i) => {
    const r = dataStart + i;
    const alt = i % 2 === 0;
    const textS = alt ? S.CELL : S.CELL_ALT;
    const qtyS = alt ? S.QTY : S.QTY_ALT;
    const usdS = alt ? S.USD : S.USD_ALT;

    const posObj = d.positions?.find(p => p.asset === disp.asset);
    const cpuCached = posObj
      ? (resolveOpeningCostBasis(posObj, d.autoCostBasis).openingCostPerUnit ?? 0)
      : 0;
    const cbCached = disp.amountSold * cpuCached;
    const adjCached = disp.proceeds - cbCached;

    sumAmountSold += disp.amountSold;
    sumProceeds += disp.proceeds;
    sumApiPnl += disp.apiPnl;
    sumCostBasis += cbCached;
    sumAdjPnl += adjCached;

    const cpuFormula = `IFERROR(VLOOKUP(B${r},${cbLookupRange},5,FALSE),0)`;
    const cbFormula = `C${r}*F${r}`;
    const adjFormula = `D${r}-G${r}`;

    rows += row(
      r,
      22,
      sc(r, 1, disp.date, textS, sst) +
        sc(r, 2, disp.asset, alt ? S.CELL_BOLD : S.CELL_BOLD_ALT, sst) +
        nc(r, 3, disp.amountSold, qtyS) +
        nc(r, 4, disp.proceeds, usdS) +
        nc(r, 5, disp.apiPnl, getPnlCellStyle(disp.apiPnl, alt)) +
        fc(r, 6, cpuFormula, S.FORMULA_PRICE, cpuCached) +
        fc(r, 7, cbFormula, S.FORMULA_USD, cbCached) +
        fc(
          r,
          8,
          adjFormula,
          adjCached >= 0.005 ? S.FORMULA_G : adjCached <= -0.005 ? S.FORMULA_R : S.FORMULA_USD,
          adjCached
        )
    );
  });

  if (disposals.length === 0) {
    rows += row(dataStart, 22, sc(dataStart, 1, 'No disposal events in this period.', S.CELL, sst));
    merges.push(`A${dataStart}:H${dataStart}`);
  }

  const dataEnd = dataStart + Math.max(disposals.length, 1) - 1;
  const totalRow = dataEnd + 1;

  rows += row(
    totalRow,
    24,
    sc(totalRow, 1, 'TOTAL', S.TOTAL_LBL, sst) +
      sc(totalRow, 2, '', S.TOTAL_LBL, sst) +
      fc(totalRow, 3, `SUM(C${dataStart}:C${dataEnd})`, S.TOTAL_QTY, sumAmountSold) +
      fc(totalRow, 4, `SUM(D${dataStart}:D${dataEnd})`, S.TOTAL_USD, sumProceeds) +
      fc(
        totalRow,
        5,
        `SUM(E${dataStart}:E${dataEnd})`,
        sumApiPnl >= 0.005 ? S.TOTAL_GREEN : sumApiPnl <= -0.005 ? S.TOTAL_RED : S.TOTAL_USD,
        sumApiPnl
      ) +
      sc(totalRow, 6, '', S.TOTAL_LBL, sst) +
      fc(totalRow, 7, `SUM(G${dataStart}:G${dataEnd})`, S.TOTAL_USD, sumCostBasis) +
      fc(
        totalRow,
        8,
        `SUM(H${dataStart}:H${dataEnd})`,
        sumAdjPnl >= 0.005 ? S.TOTAL_GREEN : sumAdjPnl <= -0.005 ? S.TOTAL_RED : S.TOTAL_USD,
        sumAdjPnl
      )
  );

  const cols = [
    `<col min="1" max="1" width="14" customWidth="1"/>`,
    `<col min="2" max="2" width="14" customWidth="1"/>`,
    `<col min="3" max="3" width="16" customWidth="1"/>`,
    `<col min="4" max="4" width="16" customWidth="1"/>`,
    `<col min="5" max="5" width="16" customWidth="1"/>`,
    `<col min="6" max="6" width="20" customWidth="1"/>`,
    `<col min="7" max="7" width="16" customWidth="1"/>`,
    `<col min="8" max="8" width="18" customWidth="1"/>`,
  ].join('');

  return sheet(rows, cols, merges, 4);
}

function buildTradeLogSheet(d: StellarExportData, sst: SST): string {
  let rows = '';
  const merges: string[] = [];

  rows += row(1, 40, sc(1, 1, 'Full Trade Log  |  Chronological Record', S.TITLE, sst));
  merges.push('A1:I1');

  const hdrs: [string, boolean][] = [
    ['Date', false],
    ['Type', false],
    ['Category', false],
    ['Action', false],
    ['Amount', false],
    ['Price ($)', true],
    ['Value ($)', true],
    ['Realized P&L ($)', true],
    ['Price Source', false],
  ];
  rows += row(
    2,
    26,
    hdrs
      .map(([h, isRight], i) => sc(2, i + 1, h, isRight ? S.TBL_HDR_RIGHT : S.TBL_HDR, sst))
      .join('')
  );

  const trades = d.trades ?? [];
  let sumValue = 0;
  let sumPnl = 0;

  trades.forEach((t, i) => {
    const r = i + 3;
    const alt = i % 2 === 0;
    const bg = alt ? S.CELL : S.CELL_ALT;
    const priceS = alt ? S.PRICE : S.PRICE_ALT;

    const priceNum = parseNumeric(t.price);
    const valNum = parseNumeric(t.usdc);
    const pnlNum = Number.isFinite(Number(t.pnlNum)) ? Number(t.pnlNum) : 0;

    sumValue += valNum;
    sumPnl += pnlNum;

    const typeStyle =
      t.type === 'BUY' ? S.BADGE_BUY : t.type === 'SELL' ? S.BADGE_SELL : S.BADGE_SWAP;
    const categoryLabel = t.category === 'defi' ? 'DeFi' : 'Spot';
    const cleanAction = String(t.action || '')
      .replace(/\s+/g, ' ')
      .trim();
    const actionDisplay =
      t.label && !cleanAction.toUpperCase().includes(t.label.toUpperCase())
        ? `${cleanAction} (${t.label})`
        : cleanAction;

    rows += row(
      r,
      21,
      sc(r, 1, t.date, bg, sst) +
        sc(r, 2, t.type, typeStyle, sst) +
        sc(r, 3, categoryLabel, bg, sst) +
        sc(r, 4, actionDisplay, bg, sst) +
        sc(r, 5, t.amount, bg, sst) +
        nc(r, 6, priceNum || null, priceS) +
        nc(r, 7, valNum, getUsdCellStyle(valNum, alt)) +
        nc(r, 8, Math.abs(pnlNum) > 1e-9 ? pnlNum : null, getPnlCellStyle(pnlNum, alt)) +
        sc(r, 9, t.source ?? '', bg, sst)
    );
  });

  if (trades.length === 0) {
    rows += row(3, 22, sc(3, 1, 'No trade data recorded for this period.', S.CELL, sst));
    merges.push('A3:I3');
  }

  const dataStart = 3;
  const dataEnd = dataStart + Math.max(trades.length, 1) - 1;
  const totalRow = dataEnd + 1;

  rows += row(
    totalRow,
    24,
    sc(totalRow, 1, `TOTAL (${trades.length} trades)`, S.TOTAL_LBL, sst) +
      sc(totalRow, 2, '', S.TOTAL_LBL, sst) +
      sc(totalRow, 3, '', S.TOTAL_LBL, sst) +
      sc(totalRow, 4, '', S.TOTAL_LBL, sst) +
      sc(totalRow, 5, '', S.TOTAL_LBL, sst) +
      sc(totalRow, 6, '', S.TOTAL_LBL, sst) +
      fc(totalRow, 7, `SUM(G${dataStart}:G${dataEnd})`, getTotalUsdStyle(sumValue), sumValue) +
      fc(totalRow, 8, `SUM(H${dataStart}:H${dataEnd})`, getTotalPnlStyle(sumPnl), sumPnl) +
      sc(totalRow, 9, '', S.TOTAL_LBL, sst)
  );

  const cols = [
    `<col min="1" max="1" width="14" customWidth="1"/>`,
    `<col min="2" max="2" width="10" customWidth="1"/>`,
    `<col min="3" max="3" width="11" customWidth="1"/>`,
    `<col min="4" max="4" width="22" customWidth="1"/>`,
    `<col min="5" max="5" width="34" customWidth="1"/>`,
    `<col min="6" max="6" width="15" customWidth="1"/>`,
    `<col min="7" max="7" width="14" customWidth="1"/>`,
    `<col min="8" max="8" width="16" customWidth="1"/>`,
    `<col min="9" max="9" width="52" customWidth="1"/>`,
  ].join('');

  return sheet(rows, cols, merges, 2);
}

function buildDefiVaultsSheet(vaults: StellarDefiPositionRow[], sst: SST): string {
  let rows = '';
  const merges: string[] = [];

  rows += row(1, 40, sc(1, 1, 'DeFi & Yield Vault Positions', S.TITLE, sst));
  merges.push('A1:J1');

  const hdrs: [string, boolean][] = [
    ['Vault', false],
    ['Asset', false],
    ['Deposited ($)', true],
    ['Withdrawn ($)', true],
    ['Cost Basis ($)', true],
    ['Vault Shares', true],
    ['Share NAV ($)', true],
    ['Current Value ($)', true],
    ['Yield P&L ($)', true],
    ['ROI %', true],
  ];
  rows += row(
    2,
    26,
    hdrs
      .map(([h, isRight], i) => sc(2, i + 1, h, isRight ? S.TBL_HDR_RIGHT : S.TBL_HDR, sst))
      .join('')
  );

  const dataStart = 3;
  let sumDeposited = 0;
  let sumWithdrawn = 0;
  let sumCostBasis = 0;
  let sumValue = 0;
  let sumPnl = 0;

  vaults.forEach((v, i) => {
    const r = dataStart + i;
    const alt = i % 2 === 0;
    const bg = alt ? S.CELL : S.CELL_ALT;
    const qtyS = alt ? S.QTY : S.QTY_ALT;
    const priceS = alt ? S.PRICE : S.PRICE_ALT;

    const deposited = Number(v.deposited || 0);
    const withdrawn = Number(v.withdrawn || 0);
    const costBasis = Number(v.costBasis ?? deposited);
    const shares = Number(v.shares || 0);
    const nav = Number(v.currentPrice || 0);
    const curVal = Number(v.currentValue || 0);
    const pnlVal = Number(v.pnl ?? v.unrealized ?? 0);
    const roi = costBasis > 0 ? pnlVal / costBasis : 0;

    sumDeposited += deposited;
    sumWithdrawn += withdrawn;
    sumCostBasis += costBasis;
    sumValue += curVal;
    sumPnl += pnlVal;

    rows += row(
      r,
      22,
      sc(r, 1, v.label || `${v.asset} Vault`, alt ? S.CELL_BOLD : S.CELL_BOLD_ALT, sst) +
        sc(r, 2, v.asset, bg, sst) +
        nc(r, 3, deposited, getUsdCellStyle(deposited, alt)) +
        nc(r, 4, withdrawn, getUsdCellStyle(withdrawn, alt)) +
        nc(r, 5, costBasis, getUsdCellStyle(costBasis, alt)) +
        nc(r, 6, shares, qtyS) +
        nc(r, 7, nav, priceS) +
        nc(r, 8, curVal, getUsdCellStyle(curVal, alt)) +
        nc(r, 9, pnlVal, getPnlCellStyle(pnlVal, alt)) +
        fc(r, 10, `IF(E${r}>0,I${r}/E${r},0)`, roi >= 0 ? S.PCT_GREEN : S.PCT_RED, roi)
    );
  });

  const dataEnd = dataStart + Math.max(vaults.length, 1) - 1;
  const totalRow = dataEnd + 1;
  const totalRoi = sumCostBasis > 0 ? sumPnl / sumCostBasis : 0;

  rows += row(
    totalRow,
    24,
    sc(totalRow, 1, 'TOTAL', S.TOTAL_LBL, sst) +
      sc(totalRow, 2, '', S.TOTAL_LBL, sst) +
      fc(
        totalRow,
        3,
        `SUM(C${dataStart}:C${dataEnd})`,
        getTotalUsdStyle(sumDeposited),
        sumDeposited
      ) +
      fc(
        totalRow,
        4,
        `SUM(D${dataStart}:D${dataEnd})`,
        getTotalUsdStyle(sumWithdrawn),
        sumWithdrawn
      ) +
      fc(
        totalRow,
        5,
        `SUM(E${dataStart}:E${dataEnd})`,
        getTotalUsdStyle(sumCostBasis),
        sumCostBasis
      ) +
      sc(totalRow, 6, '', S.TOTAL_LBL, sst) +
      sc(totalRow, 7, '', S.TOTAL_LBL, sst) +
      fc(totalRow, 8, `SUM(H${dataStart}:H${dataEnd})`, getTotalUsdStyle(sumValue), sumValue) +
      fc(totalRow, 9, `SUM(I${dataStart}:I${dataEnd})`, getTotalPnlStyle(sumPnl), sumPnl) +
      fc(
        totalRow,
        10,
        `IF(E${totalRow}>0,I${totalRow}/E${totalRow},0)`,
        totalRoi >= 0 ? S.PCT_GREEN : S.PCT_RED,
        totalRoi
      )
  );

  const cols = [
    `<col min="1" max="1" width="28" customWidth="1"/>`,
    `<col min="2" max="2" width="12" customWidth="1"/>`,
    `<col min="3" max="3" width="15" customWidth="1"/>`,
    `<col min="4" max="4" width="15" customWidth="1"/>`,
    `<col min="5" max="5" width="15" customWidth="1"/>`,
    `<col min="6" max="6" width="16" customWidth="1"/>`,
    `<col min="7" max="7" width="15" customWidth="1"/>`,
    `<col min="8" max="8" width="16" customWidth="1"/>`,
    `<col min="9" max="9" width="15" customWidth="1"/>`,
    `<col min="10" max="10" width="12" customWidth="1"/>`,
  ].join('');

  return sheet(rows, cols, merges, 2);
}

function rel(id: string, type: string, target: string): string {
  const base = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  return `<Relationship Id="${id}" Type="${base}${type}" Target="${target}"/>`;
}

function buildXlsxZip(d: StellarExportData): Uint8Array {
  const sst = makeSST();
  const disposals = normalizeDisposals(d);

  const summary = buildSummarySheet(d, disposals, sst);
  const chartXml = buildChartXml(summary.chartConfig);
  const drawingXml = buildDrawingXml();

  const sheets: { name: string; xml: string }[] = [
    { name: 'Summary', xml: summary.xml },
    { name: 'Cost Basis', xml: buildCostBasisSheet(d, sst) },
    { name: 'Disposals', xml: buildDisposalsSheet(d, disposals, sst) },
    { name: 'Trade Log', xml: buildTradeLogSheet(d, sst) },
  ];

  if (d.defiPositions && d.defiPositions.length > 0) {
    sheets.push({ name: 'DeFi Vaults', xml: buildDefiVaultsSheet(d.defiPositions, sst) });
  }

  const sstXml = sst.xml();

  const sheetOverrides = sheets
    .map(
      (_, idx) =>
        `  <Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('\n');

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml"  ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml"          ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
${sheetOverrides}
  <Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>
  <Override PartName="/xl/charts/chart1.xml"     ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>
  <Override PartName="/xl/sharedStrings.xml"     ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
  <Override PartName="/xl/styles.xml"            ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${rel('rId1', 'officeDocument', 'xl/workbook.xml')}
</Relationships>`;

  const sheetNodes = sheets
    .map((s, idx) => `    <sheet name="${xe(s.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`)
    .join('\n');

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
${sheetNodes}
  </sheets>
</workbook>`;

  const stylesRelId = `rId${sheets.length + 1}`;
  const sstRelId = `rId${sheets.length + 2}`;
  const wbRelsList = [
    ...sheets.map((_, idx) => rel(`rId${idx + 1}`, 'worksheet', `worksheets/sheet${idx + 1}.xml`)),
    rel(stylesRelId, 'styles', 'styles.xml'),
    rel(sstRelId, 'sharedStrings', 'sharedStrings.xml'),
  ].join('\n  ');

  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${wbRelsList}
</Relationships>`;

  const sheet1Rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${rel('rId1', 'drawing', '../drawings/drawing1.xml')}
</Relationships>`;

  const drawing1Rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${rel('rId1', 'chart', '../charts/chart1.xml')}
</Relationships>`;

  const entries: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(rootRels),
    'xl/workbook.xml': strToU8(workbook),
    'xl/_rels/workbook.xml.rels': strToU8(wbRels),
    'xl/styles.xml': strToU8(stylesXml()),
    'xl/sharedStrings.xml': strToU8(sstXml),
    'xl/worksheets/_rels/sheet1.xml.rels': strToU8(sheet1Rels),
    'xl/drawings/drawing1.xml': strToU8(drawingXml),
    'xl/drawings/_rels/drawing1.xml.rels': strToU8(drawing1Rels),
    'xl/charts/chart1.xml': strToU8(chartXml),
  };

  sheets.forEach((s, idx) => {
    entries[`xl/worksheets/sheet${idx + 1}.xml`] = strToU8(s.xml);
  });

  return buildZipFromParts(entries);
}

function downloadBlob(data: Uint8Array, filename: string, mime: string): void {
  const blob = new Blob([data.buffer as ArrayBuffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function exportStellarReport(stellar: StellarExportData): void {
  const zip = buildXlsxZip(stellar);
  const suffix = stellar.period.replace(/[^a-zA-Z0-9_-]/g, '_');
  downloadBlob(
    zip,
    `swiftex_stellar_pnl_${suffix}.xlsx`,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
}
