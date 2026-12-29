/* ============================================================
   FINANCEPRO Versão 5.5 - LÓGICA COMPLETA EM ARQUIVO ÚNICO
   ============================================================ */
const CONFIG = {
    APP_NAME: 'FinancePro',
    VERSION: '5.5',
    STORAGE_KEY: 'financepro_data',
    DEMO_DATA: false,
    SCHEMA_VERSION: 5,
    BACKUP_REMINDER_DAYS: 15,
    MARKET: {
        DEFAULT_PROVIDER: 'brapi',
        AUTO_UPDATE_INTERVAL: 15,
        CACHE_TTL: 5
    },
    INDEXER: {
        SERIES: { CDI: '12', SELIC: '1178', IPCA: '433' },
        MAX_RETRIES: 2,
        MIN_COVERAGE_RATIO: 0.7
    }
};

const DEFAULT_CATEGORIES = {
    entrada: ['Salário', 'Renda Extra', 'Investimentos', 'Freelance', 'Reembolso', 'Venda', 'Bolsa', 'Outros'],
    saida: ['Alimentação', 'Transporte', 'Moradia', 'Lazer', 'Compras', 'Saúde', 'Assinaturas', 'Educação', 'Serviços', 'Impostos', 'Outros']
};

const DEFAULT_ACCOUNTS = ['Conta Corrente', 'Conta Poupança', 'Dinheiro', 'Investimentos'];

function getDefaultCategoriesClone() {
    return {
        entrada: [...DEFAULT_CATEGORIES.entrada],
        saida: [...DEFAULT_CATEGORIES.saida]
    };
}

function getDefaultAccountsClone() {
    return [...DEFAULT_ACCOUNTS];
}

function migrateState(rawData) {
    const data = (rawData && typeof rawData === 'object') ? { ...rawData } : {};

    if (!Array.isArray(data.transactions)) data.transactions = [];
    if (!Array.isArray(data.goals)) data.goals = [];
    if (!Array.isArray(data.budgets)) data.budgets = [];
    if (!Array.isArray(data.cards)) data.cards = [];
    if (!Array.isArray(data.operations)) data.operations = [];
    if (!Array.isArray(data.dividends)) data.dividends = [];
    if (!Array.isArray(data.dailySnapshots)) data.dailySnapshots = [];

    if (!data.assetScores || typeof data.assetScores !== 'object') data.assetScores = {};
    if (!data.customFundamentals || typeof data.customFundamentals !== 'object') data.customFundamentals = {};
    if (!data.marketCache || typeof data.marketCache !== 'object') data.marketCache = {};
    if (!data.indexerCache || typeof data.indexerCache !== 'object') data.indexerCache = {};
    if (!data.benchmarkCache || typeof data.benchmarkCache !== 'object') data.benchmarkCache = {};

    data.marketSettings = {
        provider: CONFIG.MARKET.DEFAULT_PROVIDER,
        autoUpdate: true,
        updateInterval: CONFIG.MARKET.AUTO_UPDATE_INTERVAL,
        cacheTTL: CONFIG.MARKET.CACHE_TTL,
        apiKey: '',
        ...(data.marketSettings && typeof data.marketSettings === 'object' ? data.marketSettings : {})
    };
    data.marketSettings.provider = 'brapi';

    data.quickEntrySettings = {
        defaultExpenseAccount: '',
        defaultIncomeAccount: '',
        autoSuggestCategory: true,
        ...(data.quickEntrySettings && typeof data.quickEntrySettings === 'object' ? data.quickEntrySettings : {})
    };

    // Migração segura de categorias para dentro de App.state
    const baseCats = getDefaultCategoriesClone();
    const existingCats = (data.categories && typeof data.categories === 'object') ? data.categories : {};
    const entradaSet = new Set(Array.isArray(existingCats.entrada) && existingCats.entrada.length ? existingCats.entrada : baseCats.entrada);
    const saidaSet = new Set(Array.isArray(existingCats.saida) && existingCats.saida.length ? existingCats.saida : baseCats.saida);
    data.transactions.forEach(t => {
        if (t.tipo === 'entrada' && t.categoria && t.categoria !== 'Pagamento de Fatura') entradaSet.add(t.categoria);
        if (t.tipo === 'saida' && t.categoria) saidaSet.add(t.categoria);
    });
    data.categories = {
        entrada: Array.from(entradaSet),
        saida: Array.from(saidaSet)
    };

    // Migração segura de contas para dentro de App.state
    const accSet = new Set(Array.isArray(data.accounts) && data.accounts.length ? data.accounts : getDefaultAccountsClone());
    data.transactions.forEach(t => {
        if (t.tipo === 'transferencia') {
            if (t.contaOrigem) accSet.add(t.contaOrigem);
            if (t.contaDestino) accSet.add(t.contaDestino);
        } else if (!t.cardId && t.conta && !String(t.conta).startsWith('Cartão ')) {
            accSet.add(t.conta);
        }
    });
    data.accounts = Array.from(accSet);

    // Reconciliação idempotente de proventos entre operations (DIVIDEND) e dividends
    const normTicker = (t) => String(t || '').trim().toUpperCase();
    const normVal = (v) => Math.round((parseFloat(v) || 0) * 100) / 100;
    const inferredAssetType = {};
    data.operations.forEach(op => {
        const tk = normTicker(op.ticker);
        if (tk && op.assetType && !inferredAssetType[tk]) {
            inferredAssetType[tk] = op.assetType;
        }
    });

    const divById = new Map();
    data.dividends.forEach(d => {
        if (!d.id) d.id = generateId();
        d.ticker = normTicker(d.ticker);
        d.value = normVal(d.value);
        divById.set(d.id, d);
    });

    const usedDivIds = new Set();
    data.operations.forEach(op => {
        if (op.operationType === 'DIVIDEND' && op.dividendId && divById.has(op.dividendId)) {
            usedDivIds.add(op.dividendId);
        }
    });

    data.operations.forEach(op => {
        if (op.operationType !== 'DIVIDEND') return;
        const tk = normTicker(op.ticker);
        const dt = String(op.date || '').trim();
        const val = normVal(op.value !== undefined && op.value !== null ? op.value : ((parseFloat(op.quantity) || 0) * (parseFloat(op.unitPrice) || 0)));
        op.ticker = tk;
        op.value = val;
        if (op.dividendId && divById.has(op.dividendId)) {
            usedDivIds.add(op.dividendId);
            return;
        }
        let matched = data.dividends.find(d => !usedDivIds.has(d.id) && normTicker(d.ticker) === tk && String(d.date || '').trim() === dt && normVal(d.value) === val);
        if (!matched) {
            const newDivId = op.dividendId || generateId();
            matched = {
                id: newDivId,
                ticker: tk,
                date: dt,
                value: val,
                type: op.notes || 'Dividendo'
            };
            data.dividends.push(matched);
            divById.set(matched.id, matched);
        }
        op.dividendId = matched.id;
        usedDivIds.add(matched.id);
    });

    data.dividends.forEach(d => {
        const hasMirror = data.operations.some(o => o.operationType === 'DIVIDEND' && o.dividendId === d.id);
        if (!hasMirror) {
            const tk = normTicker(d.ticker);
            data.operations.push({
                id: generateId(),
                ticker: tk,
                assetType: inferredAssetType[tk] || 'STOCK',
                operationType: 'DIVIDEND',
                date: d.date,
                quantity: 0,
                unitPrice: 0,
                value: normVal(d.value),
                fees: 0,
                taxes: 0,
                notes: d.type || 'Provento',
                dividendId: d.id
            });
        }
    });

    if (data.lastBackupDate === undefined) data.lastBackupDate = null;
    if (data.theme !== 'dark' && data.theme !== 'light') data.theme = 'light';
    if (typeof data.privacyMode !== 'boolean') data.privacyMode = false;
    if (!data.passiveIncomeGoal || isNaN(data.passiveIncomeGoal)) data.passiveIncomeGoal = 800;
    if (!data.dashboardFilter) data.dashboardFilter = 'month';

    data.schemaVersion = CONFIG.SCHEMA_VERSION;
    return data;
}

const ASSET_TYPES = ['STOCK', 'FII', 'BOND', 'ETF', 'CRYPTO', 'CUSTOM'];
const DAYS_COUNT_OPTIONS = ['252', '365'];

const ASSET_TYPE_META = {
    STOCK:  { label: 'Ações',      icon: 'fa-building',      color: '#6c5ce7', bg: 'rgba(108,92,231,0.14)', placeholder: 'Ex: PETR4, VALE3, ITUB4' },
    FII:    { label: 'FIIs',       icon: 'fa-city',          color: '#00b894', bg: 'rgba(0,184,148,0.14)',  placeholder: 'Ex: MXRF11, HGLG11, XPML11' },
    BOND:   { label: 'Renda Fixa', icon: 'fa-shield-halved', color: '#0984e3', bg: 'rgba(9,132,227,0.14)',  placeholder: 'Ex: CDB Nubank, Tesouro Selic' },
    ETF:    { label: 'ETFs',       icon: 'fa-layer-group',   color: '#e6a100', bg: 'rgba(253,203,110,0.22)',placeholder: 'Ex: BOVA11, IVVB11, HASH11' },
    CRYPTO: { label: 'Cripto',     icon: 'fa-coins',         color: '#e17055', bg: 'rgba(225,112,85,0.14)', placeholder: 'Ex: BTC, ETH, SOL' },
    CUSTOM: { label: 'Outros',     icon: 'fa-wallet',        color: '#636e72', bg: 'rgba(99,110,114,0.14)', placeholder: 'Ex: BDR, Fundo, Previdência' }
};

const OPERATION_TYPE_META = {
    BUY:           { label: 'Compra',        badge: 'badge-success' },
    SELL:          { label: 'Venda',         badge: 'badge-danger'  },
    DIVIDEND:      { label: 'Provento',      badge: 'badge-info'    },
    SPLIT:         { label: 'Desdobramento', badge: 'badge-warning' },
    REVERSE_SPLIT: { label: 'Grupamento',    badge: 'badge-warning' },
    BONUS:         { label: 'Bonificação',   badge: 'badge-info'    }
};

const POPULAR_TICKERS = {
    STOCK:  ['PETR4', 'VALE3', 'ITUB4', 'BBAS3', 'BBDC4', 'WEGE3', 'ABEV3', 'TAEE11', 'EGIE3', 'SANB11', 'BBSE3', 'ITSA4', 'RENT3'],
    FII:    ['MXRF11', 'HGLG11', 'XPML11', 'KNRI11', 'KNCR11', 'VISC11', 'BTLG11', 'XPLG11', 'CPTS11', 'HGRU11'],
    ETF:    ['BOVA11', 'IVVB11', 'SMAL11', 'HASH11', 'DIVO11', 'WRLD11'],
    CRYPTO: ['BTC', 'ETH', 'SOL', 'USDT', 'BNB'],
    BOND:   ['CDB-NUBANK', 'CDB-INTER', 'TESOURO-SELIC', 'TESOURO-IPCA', 'LCI-BANCO'],
    CUSTOM: ['AAPL34', 'MSFT34', 'GOGL34', 'AMZO34']
};

const FIXED_INCOME_PRESETS = [
    { label: 'CDB 100% CDI',  name: 'CDB 100% CDI',  mode: 'cdi_pct',   rate: 100 },
    { label: 'CDB 110% CDI',  name: 'CDB 110% CDI',  mode: 'cdi_pct',   rate: 110 },
    { label: 'Tesouro Selic', name: 'TESOURO SELIC', mode: 'selic',     rate: 100 },
    { label: 'Tesouro IPCA+', name: 'TESOURO IPCA+', mode: 'ipca_plus', rate: 6 },
    { label: 'Prefixado',     name: 'PREFIXADO',     mode: 'fixo',      rate: 12 }
];

function getAssetMeta(type) { return ASSET_TYPE_META[type] || ASSET_TYPE_META.CUSTOM; }
function getOperationMeta(type) { return OPERATION_TYPE_META[type] || { label: type, badge: 'badge-info' }; }

/* ============================================================
   STORAGE & HELPERS
   ============================================================ */
class StorageManager {
    static isQuotaError(e) {
        if (!e) return false;
        return e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014;
    }
    static save(key, data) {
        try {
            localStorage.setItem(key, JSON.stringify(data));
            return { ok: true, isQuotaError: false };
        } catch (e) {
            console.error('Erro ao salvar:', e);
            return { ok: false, isQuotaError: StorageManager.isQuotaError(e), error: e };
        }
    }
    static load(key) {
        try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; }
        catch (e) {
            const backup = localStorage.getItem(key + '_backup');
            if (backup) { try { return JSON.parse(backup); } catch (e2) { return null; } }
            return null;
        }
    }
    static backup(key) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object') return;
            const { marketCache, indexerCache, benchmarkCache, ...leanBackup } = parsed;
            localStorage.setItem(key + '_backup', JSON.stringify(leanBackup));
        } catch (e) {
            console.error('Erro ao atualizar backup local:', e);
        }
    }
    static remove(key) { localStorage.removeItem(key); }
}

function generateId() { return 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).substr(2, 8); }
function formatDateISO(y, m, d) { return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`; }
function parseDateToISO(date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function getTodayISO() { return parseDateToISO(new Date()); }
function addMonthsSafe(baseDate, monthsToAdd) {
    const totalMonths = baseDate.getFullYear() * 12 + baseDate.getMonth() + monthsToAdd;
    const targetYear = Math.floor(totalMonths / 12);
    const targetMonth = ((totalMonths % 12) + 12) % 12;
    const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
    return new Date(targetYear, targetMonth, Math.min(baseDate.getDate(), lastDay));
}

function getCurrentYearMonth() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function shiftYearMonth(ym, deltaMonths) {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, (m - 1) + deltaMonths, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatYearMonthLabel(ym) {
    const [y, m] = ym.split('-').map(Number);
    return `${getMonthName(m - 1)}/${y}`;
}

function isPrivacyMode() {
    return typeof App !== 'undefined' && !!(App.state && App.state.privacyMode);
}

function formatCurrency(value, maskable = true) {
    if (maskable && isPrivacyMode()) {
        return '<span class="secret-money">R$ ***,**</span>';
    }
    if (value === undefined || value === null || isNaN(value)) value = 0;
    const abs = Math.abs(value);
    const formatted = abs.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const txt = value < 0 ? `-R$ ${formatted}` : `R$ ${formatted}`;
    return maskable ? `<span class="secret-money">${txt}</span>` : txt;
}

function formatSignedCurrency(value, forceSign = null) {
    if (isPrivacyMode()) {
        return '<span class="secret-money">R$ ***,**</span>';
    }
    const prefix = forceSign !== null ? forceSign : (value >= 0 ? '+' : '');
    return `${prefix}${formatCurrency(value)}`;
}

function formatCurrencyPlain(value, maskable = false) {
    if (maskable && isPrivacyMode()) return 'R$ ***,**';
    if (value === undefined || value === null || isNaN(value)) return 'R$ 0,00';
    const abs = Math.abs(value);
    const formatted = abs.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return value < 0 ? `-R$ ${formatted}` : `R$ ${formatted}`;
}

function formatCurrencyCompact(value) {
    if (isPrivacyMode()) return 'R$ ***,**';
    if (value == null || isNaN(value)) return 'R$ 0';
    const abs = Math.abs(value);
    if (abs >= 1e6) return 'R$ ' + (value / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return 'R$ ' + (value / 1e3).toFixed(1) + 'K';
    return formatCurrencyPlain(value);
}

function formatPercent(value) {
    if (value == null || isNaN(value)) return '0,00%';
    return value.toFixed(2).replace('.', ',') + '%';
}

function formatDateBR(dateStr) {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-');
    return `${d}/${m}/${y}`;
}

function getMonthName(m) {
    return ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'][m];
}

function getMonthShort(m) {
    return ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'][m];
}

function parseDate(s) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
}

function sanitizeInput(str) {
    if (!str) return '';
    return String(str).replace(/[<>]/g, '').trim();
}

function escapeAttr(str) {
    return sanitizeInput(str).replace(/'/g, '&#39;').replace(/"/g, '&quot;');
}

function daysBetween(a, b) {
    return Math.ceil((parseDate(b) - parseDate(a)) / (1000 * 60 * 60 * 24));
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function setInputDateQuick(inputId, offsetDays = 0) {
    const el = document.getElementById(inputId);
    if (!el) return;
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    el.value = parseDateToISO(d);
    el.dispatchEvent(new Event('change'));
}

function toggleChartEmpty(canvasId, isEmpty, message = 'Sem dados no período') {
    const canvas = document.getElementById(canvasId);
    if (!canvas || !canvas.parentElement) return null;
    const parent = canvas.parentElement;
    let emptyEl = parent.querySelector('.chart-empty-msg');
    if (isEmpty) {
        canvas.style.display = 'none';
        if (!emptyEl) {
            emptyEl = document.createElement('div');
            emptyEl.className = 'chart-empty-msg';
            parent.appendChild(emptyEl);
        }
        emptyEl.textContent = message;
        return null;
    }
    canvas.style.display = 'block';
    if (emptyEl) emptyEl.remove();
    return canvas;
}

/* ============================================================
   HELPERS DE CARTÃO, PAGAMENTO DE FATURA & CONTAS A PAGAR
   ============================================================ */
function isInvoicePaymentTx(tx) {
    return !!(tx && tx.isInvoicePayment === true && tx.paidCardId);
}

function getInvoiceMonth(dateStr, card) {
    const d = parseDate(dateStr);
    let m = d.getMonth(), y = d.getFullYear();
    if (d.getDate() > (card.fechamento || 1)) {
        m++;
        if (m > 11) { m = 0; y++; }
    }
    return `${y}-${String(m + 1).padStart(2, '0')}`;
}

function getInvoiceDueDate(invoiceMonth, card) {
    const [y, m] = invoiceMonth.split('-').map(Number);
    let dueMonth = m, dueYear = y;
    if ((card.vencimento || 10) < (card.fechamento || 1)) {
        dueMonth++;
        if (dueMonth > 12) { dueMonth = 1; dueYear++; }
    }
    const lastDay = new Date(dueYear, dueMonth, 0).getDate();
    const day = Math.min(card.vencimento || 10, lastDay);
    return `${dueYear}-${String(dueMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getCardInvoiceTotal(card, invoiceMonth) {
    const rawExpenses = App.state.transactions
        .filter(t => t.tipo === 'saida' && t.cardId === card.id && !isInvoicePaymentTx(t))
        .filter(t => getInvoiceMonth(t.data, card) === invoiceMonth)
        .reduce((s, t) => s + (t.valor || 0), 0);

    const paidForMonth = App.state.transactions
        .filter(t => isInvoicePaymentTx(t) && t.paidCardId === card.id && (t.invoiceMonth || getInvoiceMonth(t.data, card)) === invoiceMonth)
        .reduce((s, t) => s + (t.valor || 0), 0);

    return Math.max(0, Math.round((rawExpenses - paidForMonth) * 100) / 100);
}

function getCardCurrentInvoice(card) {
    return getCardInvoiceTotal(card, getInvoiceMonth(getTodayISO(), card));
}

function getCardUsedLimit(card) {
    const totalExpenses = App.state.transactions
        .filter(t => t.tipo === 'saida' && t.cardId === card.id && !isInvoicePaymentTx(t))
        .reduce((s, t) => s + (t.valor || 0), 0);

    const totalPaid = App.state.transactions
        .filter(t => isInvoicePaymentTx(t) && t.paidCardId === card.id)
        .reduce((s, t) => s + (t.valor || 0), 0);

    return Math.max(0, Math.round((totalExpenses - totalPaid) * 100) / 100);
}

function getTotalOpenInvoices() {
    return Math.round(
        (App.state.cards || []).reduce((s, c) => s + getCardUsedLimit(c), 0) * 100
    ) / 100;
}

function getCardNextInvoiceInfo(card) {
    const today = new Date();
    const todayStr = parseDateToISO(today);
    for (let offset = 0; offset < 3; offset++) {
        const d = new Date(today.getFullYear(), today.getMonth() + offset, 1);
        const invMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const dueDate = getInvoiceDueDate(invMonth, card);
        if (dueDate >= todayStr) {
            return {
                invoiceMonth: invMonth,
                dueDate,
                total: getCardInvoiceTotal(card, invMonth),
                daysLeft: daysBetween(todayStr, dueDate)
            };
        }
    }
    return null;
}

const RecurringService = {
    getPendingRecurring() {
        const now = new Date();
        const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        const recurring = App.state.transactions.filter(t => t.recorrente && t.tipo === 'saida' && !isInvoicePaymentTx(t));
        const signatures = new Map();
        recurring.forEach(t => {
            const sig = `${t.categoria}|${t.descricao || ''}`;
            const existing = signatures.get(sig);
            if (!existing || t.data > existing.data) signatures.set(sig, t);
        });
        const pending = [];
        signatures.forEach((sample, sig) => {
            const hasThisMonth = App.state.transactions.some(t =>
                t.recorrente && `${t.categoria}|${t.descricao || ''}` === sig && t.data.startsWith(currentMonth)
            );
            if (!hasThisMonth) pending.push(sample);
        });
        return pending;
    },
    registerForCurrentMonth(sampleTxId) {
        const sampleTx = App.state.transactions.find(t => t.id === sampleTxId);
        if (!sampleTx) return;
        const now = new Date();
        const originalDay = parseDate(sampleTx.data).getDate();
        const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
        const newDay = Math.min(originalDay, daysInMonth);
        const newDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(newDay).padStart(2, '0')}`;
        App.state.transactions.push({
            ...sampleTx,
            id: generateId(),
            data: newDate,
            parcelaAtual: 1,
            recorrente: true
        });
        App.saveData();
        App.ui.toast(`${sampleTx.descricao || sampleTx.categoria} marcada como paga!`, 'success');
        App.refreshAll();
    },
    getAllReminders() {
        const reminders = [];
        const todayStr = getTodayISO();
        const limitDate = new Date();
        limitDate.setDate(limitDate.getDate() + 45);
        const limitStr = parseDateToISO(limitDate);

        (App.state.cards || []).forEach(card => {
            const info = getCardNextInvoiceInfo(card);
            if (!info || info.dueDate > limitStr) return;
            reminders.push({
                type: 'card',
                title: `Fatura ${card.nome}`,
                dueDate: info.dueDate,
                value: info.total,
                daysLeft: daysBetween(todayStr, info.dueDate),
                card
            });
        });

        const now = new Date();
        const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        const recurring = App.state.transactions.filter(t => t.recorrente && t.tipo === 'saida' && !isInvoicePaymentTx(t));
        const signatures = new Map();
        recurring.forEach(t => {
            const sig = `${t.categoria}|${t.descricao || ''}`;
            const existing = signatures.get(sig);
            if (!existing || t.data > existing.data) signatures.set(sig, t);
        });
        signatures.forEach((sample, sig) => {
            const registeredTx = App.state.transactions.find(t =>
                t.recorrente && `${t.categoria}|${t.descricao || ''}` === sig && t.data.startsWith(currentMonth)
            );
            const originalDay = parseDate(sample.data).getDate();
            const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
            const dueDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(Math.min(originalDay, daysInMonth)).padStart(2, '0')}`;
            reminders.push({
                type: 'recurring',
                transaction: sample,
                registeredTx,
                title: sample.descricao || sample.categoria,
                dueDate,
                value: sample.valor,
                daysLeft: daysBetween(todayStr, dueDate),
                paid: !!registeredTx
            });
        });

        reminders.sort((a, b) => {
            const aDone = a.paid === true || (a.type === 'card' && a.value <= 0);
            const bDone = b.paid === true || (b.type === 'card' && b.value <= 0);
            if (aDone !== bDone) return aDone ? 1 : -1;
            return a.dueDate.localeCompare(b.dueDate);
        });
        return reminders;
    }
};

/* ============================================================
   DADOS INICIAIS DE DEMONSTRAÇÃO (PT-BR)
   ============================================================ */
function generateDemoData() {
    const now = new Date();
    const transactions = [];
    for (let m = 3; m >= 0; m--) {
        const month = now.getMonth() - m, year = now.getFullYear();
        const dim = new Date(year, month + 1, 0).getDate();
        transactions.push(
            { id: generateId(), data: formatDateISO(year, month, Math.min(5, dim)), valor: 8200, tipo: 'entrada', categoria: 'Salário', conta: 'Conta Corrente', descricao: 'Salário mensal', recorrente: true, parcelas: 1, parcelaAtual: 1 },
            { id: generateId(), data: formatDateISO(year, month, 10), valor: 1750, tipo: 'saida', categoria: 'Moradia', conta: 'Conta Corrente', descricao: 'Aluguel apartamento', recorrente: true, parcelas: 1, parcelaAtual: 1 },
            { id: generateId(), data: formatDateISO(year, month, 15), valor: 129, tipo: 'saida', categoria: 'Assinaturas', conta: 'Cartão Nubank', cardId: 'card_demo_1', descricao: 'Streaming & Internet', recorrente: true, parcelas: 1, parcelaAtual: 1 },
            { id: generateId(), data: formatDateISO(year, month, 18), valor: 260, tipo: 'saida', categoria: 'Transporte', conta: 'Cartão Nubank', cardId: 'card_demo_1', descricao: 'Combustível', recorrente: false, parcelas: 1, parcelaAtual: 1 },
            { id: generateId(), data: formatDateISO(year, month, Math.min(22, dim)), valor: 640, tipo: 'saida', categoria: 'Alimentação', conta: 'Cartão Nubank', cardId: 'card_demo_1', descricao: 'Supermercado', recorrente: false, parcelas: 1, parcelaAtual: 1 },
            { id: generateId(), data: formatDateISO(year, month, Math.min(12, dim)), valor: 220, tipo: 'saida', categoria: 'Lazer', conta: 'Cartão Inter', cardId: 'card_demo_2', descricao: 'Restaurante', recorrente: false, parcelas: 1, parcelaAtual: 1 }
        );
    }

    const goals = [
        { id: generateId(), nome: 'Reserva de Emergência', valorAlvo: 30000, valorAtual: 19500, dataLimite: formatDateISO(now.getFullYear() + 1, 5, 1), cor: '#6c5ce7' },
        { id: generateId(), nome: 'Viagem de Férias', valorAlvo: 12000, valorAtual: 5400, dataLimite: formatDateISO(now.getFullYear(), 11, 20), cor: '#00b894' }
    ];

    const operations = [
        { id: generateId(), ticker: 'PETR4', assetType: 'STOCK', operationType: 'BUY', date: formatDateISO(now.getFullYear() - 1, 2, 10), quantity: 100, unitPrice: 35.80, fees: 0, taxes: 0, notes: 'Petrobras PN' },
        { id: generateId(), ticker: 'ITUB4', assetType: 'STOCK', operationType: 'BUY', date: formatDateISO(now.getFullYear() - 1, 4, 12), quantity: 120, unitPrice: 31.50, fees: 0, taxes: 0, notes: 'Itaú Unibanco' },
        { id: generateId(), ticker: 'MXRF11', assetType: 'FII', operationType: 'BUY', date: formatDateISO(now.getFullYear() - 1, 6, 15), quantity: 300, unitPrice: 10.10, fees: 0, taxes: 0, notes: 'FII Maxi Renda' },
        { id: generateId(), ticker: 'HGLG11', assetType: 'FII', operationType: 'BUY', date: formatDateISO(now.getFullYear() - 1, 7, 8), quantity: 20, unitPrice: 158.00, fees: 0, taxes: 0, notes: 'FII Logística' },
        { id: generateId(), ticker: 'BOVA11', assetType: 'ETF', operationType: 'BUY', date: formatDateISO(now.getFullYear() - 1, 8, 1), quantity: 30, unitPrice: 118.00, fees: 0, taxes: 0, notes: 'ETF Ibovespa' },
        { id: generateId(), ticker: 'CDB NUBANK', assetType: 'BOND', operationType: 'BUY', date: formatDateISO(now.getFullYear() - 1, 5, 10), quantity: 1, unitPrice: 6000, fees: 0, taxes: 0, notes: 'Liquidez diária', fixedIncome: { indexer: 'CDI', spread: 100, spreadType: 'percent', fixedRate: 0, maturityDate: formatDateISO(now.getFullYear() + 1, 5, 10), daysCount: '252' } }
    ];

    const dividends = [
        { id: generateId(), ticker: 'PETR4', date: formatDateISO(now.getFullYear(), Math.max(0, now.getMonth() - 2), 15), value: 145.00, notes: 'Dividendo' },
        { id: generateId(), ticker: 'ITUB4', date: formatDateISO(now.getFullYear(), Math.max(0, now.getMonth() - 1), 10), value: 92.40, notes: 'JCP' },
        { id: generateId(), ticker: 'MXRF11', date: formatDateISO(now.getFullYear(), now.getMonth(), 14), value: 96.00, notes: 'Rendimento (FII)' },
        { id: generateId(), ticker: 'HGLG11', date: formatDateISO(now.getFullYear(), now.getMonth(), 15), value: 66.00, notes: 'Rendimento (FII)' }
    ];

    dividends.forEach(d => {
        const opMatch = operations.find(o => o.ticker === d.ticker);
        operations.push({
            id: generateId(), dividendId: d.id, ticker: d.ticker,
            assetType: opMatch ? opMatch.assetType : 'STOCK',
            operationType: 'DIVIDEND', date: d.date, quantity: 0, unitPrice: 0,
            fees: 0, taxes: 0, notes: d.notes, value: d.value
        });
    });

    const dailySnapshots = [];
    for (let i = 29; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        dailySnapshots.push({
            date: parseDateToISO(d),
            equity: Math.round((21500 + Math.sin(i / 4) * 650 + (29 - i) * 25) * 100) / 100
        });
    }

    const budgets = [
        { id: generateId(), categoria: 'Alimentação', limite: 900, mes: now.getMonth(), ano: now.getFullYear() },
        { id: generateId(), categoria: 'Transporte', limite: 450, mes: now.getMonth(), ano: now.getFullYear() },
        { id: generateId(), categoria: 'Lazer', limite: 500, mes: now.getMonth(), ano: now.getFullYear() },
        { id: generateId(), categoria: 'Moradia', limite: 2000, mes: now.getMonth(), ano: now.getFullYear() },
        { id: generateId(), categoria: 'Assinaturas', limite: 250, mes: now.getMonth(), ano: now.getFullYear() }
    ];

    const cards = [
        { id: 'card_demo_1', nome: 'Nubank', bandeira: 'Mastercard', limite: 6000, fechamento: 15, vencimento: 22, cor: '#6c5ce7' },
        { id: 'card_demo_2', nome: 'Inter', bandeira: 'Visa', limite: 8000, fechamento: 10, vencimento: 17, cor: '#e17055' }
    ];

    return {
        transactions, goals, budgets, cards, operations, dividends, dailySnapshots,
        categories: getDefaultCategoriesClone(),
        accounts: getDefaultAccountsClone(),
        lastBackupDate: null,
        theme: 'light', privacyMode: false, passiveIncomeGoal: 800,
        assetScores: { PETR4: 8, ITUB4: 9, MXRF11: 8, HGLG11: 9, BOVA11: 7, 'CDB NUBANK': 8 },
        customFundamentals: {},
        dashboardFilter: 'month',
        schemaVersion: CONFIG.SCHEMA_VERSION,
        marketCache: {
            PETR4: { price: 37.80, timestamp: Date.now() },
            ITUB4: { price: 34.90, timestamp: Date.now() },
            MXRF11: { price: 10.35, timestamp: Date.now() },
            HGLG11: { price: 162.50, timestamp: Date.now() },
            BOVA11: { price: 124.20, timestamp: Date.now() }
        },
        marketSettings: {
            provider: CONFIG.MARKET.DEFAULT_PROVIDER,
            autoUpdate: true,
            updateInterval: CONFIG.MARKET.AUTO_UPDATE_INTERVAL,
            cacheTTL: CONFIG.MARKET.CACHE_TTL,
            apiKey: ''
        },
        indexerCache: {}, indexerLastUpdate: null
    };
}

/* ============================================================
   INDEXADOR (BANCO CENTRAL - CDI, SELIC, IPCA)
   ============================================================ */
function normalizeSpread(spread, spreadType) {
    const s = parseFloat(spread);
    if (isNaN(s)) return spreadType === 'percent' ? 1 : 0;
    if (spreadType === 'percent') return s > 10 ? s / 100 : s;
    return s;
}

function formatFixedIncomeFriendly(fi) {
    if (!fi) return 'Renda Fixa';
    if (fi.indexer === 'FIXO') return `Prefixado ${String(fi.fixedRate || 0).replace('.', ',')}% ao ano`;
    if (fi.spreadType === 'percent') {
        const pct = Math.round(normalizeSpread(fi.spread, 'percent') * 100);
        return `${pct}% do ${fi.indexer}`;
    }
    return `${fi.indexer} + ${String(fi.spread || 0).replace('.', ',')}% ao ano`;
}

function getFixedIncomeModeFromData(fi) {
    if (!fi) return { mode: 'cdi_pct', rate: 100 };
    if (fi.indexer === 'FIXO') return { mode: 'fixo', rate: fi.fixedRate || 12 };
    if (fi.indexer === 'SELIC' && fi.spreadType === 'percent') return { mode: 'selic', rate: Math.round(normalizeSpread(fi.spread, 'percent') * 100) || 100 };
    if (fi.indexer === 'IPCA') return { mode: 'ipca_plus', rate: parseFloat(fi.spread) || 6 };
    if (fi.indexer === 'CDI' && fi.spreadType === 'points') return { mode: 'cdi_plus', rate: parseFloat(fi.spread) || 2 };
    return { mode: 'cdi_pct', rate: Math.round(normalizeSpread(fi.spread, 'percent') * 100) || 100 };
}

function buildFixedIncomeFromMode(mode, rate, maturityDate, daysCount = '252') {
    const val = parseFloat(rate);
    if (mode === 'selic') return { indexer: 'SELIC', spread: isNaN(val) ? 100 : val, spreadType: 'percent', fixedRate: 0, maturityDate, daysCount };
    if (mode === 'ipca_plus') return { indexer: 'IPCA', spread: isNaN(val) ? 0 : val, spreadType: 'points', fixedRate: 0, maturityDate, daysCount };
    if (mode === 'cdi_plus') return { indexer: 'CDI', spread: isNaN(val) ? 0 : val, spreadType: 'points', fixedRate: 0, maturityDate, daysCount };
    if (mode === 'fixo') return { indexer: 'FIXO', spread: 0, spreadType: 'percent', fixedRate: isNaN(val) ? 0 : val, maturityDate, daysCount };
    return { indexer: 'CDI', spread: isNaN(val) ? 100 : val, spreadType: 'percent', fixedRate: 0, maturityDate, daysCount };
}

const IndexerService = {
    _cache: {}, _isUpdating: false, _recalculating: new Set(),
    init() {
        if (App.state.indexerCache) this._cache = App.state.indexerCache;
    },
    _parseSpread(spread, spreadType) {
        const s = parseFloat(spread);
        if (isNaN(s)) return { percent: 1, points: 0 };
        if (spreadType === 'percent') return { percent: s > 10 ? s / 100 : s, points: 0 };
        return { percent: 1, points: s };
    },
    _factorCacheKey(indexer, startDate, endDate, spread, spreadType) {
        return indexer === 'FIXO' ? `${indexer}_${startDate}_${endDate}` : `${indexer}_${startDate}_${endDate}_s${spread}_${spreadType}`;
    },
    _computeFactor(indexer, series, startDate, endDate, spreadInfo) {
        const { percent, points } = spreadInfo;
        const dailyPoints = points / 100 / 252;
        let factor = 1, count = 0;
        Object.keys(series).sort().forEach(d => {
            if (d < startDate || d > endDate) return;
            const v = series[d];
            if (isNaN(v)) return;
            if (indexer === 'IPCA') {
                if (!d.endsWith('-01')) return;
                factor *= (1 + (v / 100) * percent);
                count++;
            } else {
                factor *= (1 + ((v / 100) * percent + dailyPoints));
                count++;
            }
        });
        if (indexer === 'IPCA' && points > 0) {
            const years = (parseDate(endDate) - parseDate(startDate)) / (365.25 * 24 * 60 * 60 * 1000);
            if (years > 0) factor *= Math.pow(1 + points / 100, years);
        }
        return { factor, count };
    },
    async _fetchSeries(indexer, startDate, endDate) {
        const series = CONFIG.INDEXER.SERIES[indexer];
        if (!series) return {};
        const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${series}/dados?dataInicial=${formatDateBR(startDate)}&dataFinal=${formatDateBR(endDate)}&formato=json`;
        const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        const result = {};
        if (Array.isArray(data)) {
            data.forEach(item => {
                const parts = (item.data || '').split('/');
                if (parts.length === 3) {
                    const iso = `${parts[2]}-${parts[1]}-${parts[0]}`;
                    result[iso] = parseFloat(String(item.valor).replace(',', '.'));
                }
            });
        }
        return result;
    },
    async getAccumulatedFactor(indexer, startDate, endDate, options = {}, force = false) {
        const cacheKey = this._factorCacheKey(indexer, startDate, endDate, options.spread, options.spreadType);
        const cached = this._cache[cacheKey];
        const isTodayQuery = endDate === getTodayISO();
        const isFresh = cached && (!isTodayQuery || (Date.now() - (cached.timestamp || 0) < 60 * 60 * 1000));
        if (!force && isFresh) return cached.value;
        if (indexer === 'FIXO') {
            const days = Math.max(0, Math.ceil((parseDate(endDate) - parseDate(startDate)) / (1000 * 60 * 60 * 24)));
            const factor = Math.pow(1 + (options.fixedRate || 0) / 100, days / parseInt(options.daysCount || '252', 10));
            this._cache[cacheKey] = { value: factor, timestamp: Date.now() };
            return factor;
        }
        try {
            const fresh = await this._fetchSeries(indexer, startDate, endDate);
            const now = Date.now();
            for (const [iso, v] of Object.entries(fresh)) this._cache[`${indexer}_${iso}`] = { value: v, timestamp: now };
            const merged = {};
            Object.keys(this._cache).forEach(k => {
                if (k.startsWith(`${indexer}_`) && k.slice(indexer.length + 1).indexOf('_') === -1) {
                    const dt = k.slice(indexer.length + 1);
                    if (dt >= startDate && dt <= endDate) merged[dt] = this._cache[k].value;
                }
            });
            const { factor } = this._computeFactor(indexer, merged, startDate, endDate, this._parseSpread(options.spread, options.spreadType));
            if (factor > 1) {
                this._cache[cacheKey] = { value: factor, timestamp: now };
                App.state.indexerCache = this._cache;
                App.saveData();
            }
            return factor;
        } catch (e) {
            return this.getAccumulatedFactorSync(indexer, startDate, endDate, options).factor;
        }
    },
    getAccumulatedFactorSync(indexer, startDate, endDate, options = {}) {
        const days = Math.max(0, Math.ceil((parseDate(endDate) - parseDate(startDate)) / (1000 * 60 * 60 * 24)));
        const cacheKey = this._factorCacheKey(indexer, startDate, endDate, options.spread, options.spreadType);
        if (this._cache[cacheKey]) return { factor: this._cache[cacheKey].value, days, isReliable: true };
        if (indexer === 'FIXO') {
            const factor = Math.pow(1 + (options.fixedRate || 0) / 100, days / parseInt(options.daysCount || '252', 10));
            return { factor, days, isReliable: true };
        }
        const merged = {};
        Object.keys(this._cache).forEach(k => {
            if (k.startsWith(`${indexer}_`) && k.slice(indexer.length + 1).indexOf('_') === -1) {
                const dt = k.slice(indexer.length + 1);
                if (dt >= startDate && dt <= endDate) merged[dt] = this._cache[k].value;
            }
        });
        const { factor, count } = this._computeFactor(indexer, merged, startDate, endDate, this._parseSpread(options.spread, options.spreadType));
        if (count > 0 && factor > 1) return { factor, days, isReliable: true };
        const annualRate = indexer === 'IPCA' ? 0.045 : 0.1125;
        const sp = this._parseSpread(options.spread, options.spreadType);
        const effRate = indexer === 'IPCA' ? (annualRate + sp.points / 100) : (annualRate * sp.percent + sp.points / 100);
        return { factor: Math.pow(1 + effRate, days / 365), days, isReliable: false };
    },
    async updateCache() {
        if (this._isUpdating) return;
        this._isUpdating = true;
        try {
            const today = getTodayISO();
            const bondOps = App.state.operations.filter(o => o.assetType === 'BOND' && o.fixedIncome && o.fixedIncome.indexer !== 'FIXO');
            for (const op of bondOps) {
                await this.getAccumulatedFactor(op.fixedIncome.indexer, op.date, today, op.fixedIncome, true);
                await sleep(200);
            }
        } finally {
            this._isUpdating = false;
        }
    },
    async recalculateTicker(ticker) {
        this._recalculating.add(ticker);
        App.refreshAll();
        try {
            await this.updateCache();
            App.ui.toast(`${ticker} atualizado!`, 'success');
        } finally {
            this._recalculating.delete(ticker);
            App.refreshAll();
        }
    },
    clearCache() {
        this._cache = {};
        App.state.indexerCache = {};
        App.saveData();
        App.ui.toast('Cache de renda fixa limpo.', 'info');
    }
};

/* ============================================================
   MOTOR DE POSIÇÕES
   ============================================================ */
const PositionEngine = {
    calculatePositions(operations, currentPrices = {}) {
        const map = new Map();
        const grouped = {};
        operations.forEach(op => {
            if (!op.ticker) return;
            const k = op.ticker.toUpperCase();
            if (!grouped[k]) grouped[k] = [];
            grouped[k].push(op);
        });

        for (const [ticker, ops] of Object.entries(grouped)) {
            ops.sort((a, b) => a.date.localeCompare(b.date));
            let quantity = 0, totalCost = 0, totalQuantity = 0, totalDividends = 0;
            const firstTrade = ops.find(o => o.operationType !== 'DIVIDEND') || ops[0];
            const assetType = firstTrade?.assetType || 'STOCK';
            const bondOp = ops.find(o => o.assetType === 'BOND' && o.fixedIncome);
            const isBond = !!bondOp;
            const bondInfo = bondOp ? bondOp.fixedIncome : null;

            ops.forEach(op => {
                const qty = op.quantity || 0;
                const price = op.unitPrice || 0;
                const fees = op.fees || 0;
                const taxes = op.taxes || 0;
                if (op.operationType === 'BUY') {
                    totalCost += qty * price + fees + taxes;
                    totalQuantity += qty;
                    quantity += qty;
                } else if (op.operationType === 'SELL') {
                    if (totalQuantity > 0) {
                        const costBasis = qty * (totalCost / totalQuantity);
                        totalCost = Math.max(0, totalCost - costBasis);
                        totalQuantity = Math.max(0, totalQuantity - qty);
                        quantity = Math.max(0, quantity - qty);
                    }
                } else if (op.operationType === 'BONUS') {
                    totalQuantity += qty;
                    quantity += qty;
                } else if (op.operationType === 'SPLIT' && qty > 0) {
                    totalQuantity *= qty;
                    quantity *= qty;
                } else if (op.operationType === 'REVERSE_SPLIT' && qty > 0) {
                    totalQuantity /= qty;
                    quantity /= qty;
                } else if (op.operationType === 'DIVIDEND') {
                    totalDividends += op.value || 0;
                }
            });

            const avgPrice = totalQuantity > 0 ? totalCost / totalQuantity : 0;
            const investedValue = totalQuantity > 0 ? totalCost : 0;
            let currentPrice = 0;
            let factorInfo = null;

            if (isBond && totalQuantity > 0 && bondInfo) {
                const startDate = ops.find(o => o.operationType === 'BUY')?.date || ops[0]?.date;
                const res = IndexerService.getAccumulatedFactorSync(bondInfo.indexer, startDate, getTodayISO(), bondInfo);
                currentPrice = (investedValue / totalQuantity) * res.factor;
                factorInfo = res;
            } else {
                currentPrice = currentPrices[ticker] || 0;
            }

            const hasQuote = isBond || currentPrice > 0;
            const marketValue = quantity > 0 ? (hasQuote ? quantity * currentPrice : investedValue) : 0;
            const profit = marketValue - investedValue;
            const profitPercent = investedValue > 0 ? (profit / investedValue) * 100 : 0;
            const dividendYield = investedValue > 0 ? (totalDividends / investedValue) * 100 : 0;

            map.set(ticker, {
                ticker, assetType, hasQuote,
                quantity: Math.round(quantity * 10000) / 10000,
                avgPrice: Math.round(avgPrice * 100) / 100,
                investedValue: Math.round(investedValue * 100) / 100,
                currentPrice: Math.round(currentPrice * 100) / 100,
                marketValue: Math.round(marketValue * 100) / 100,
                profit: Math.round(profit * 100) / 100,
                profitPercent: Math.round(profitPercent * 100) / 100,
                totalDividends: Math.round(totalDividends * 100) / 100,
                dividendYield: Math.round(dividendYield * 100) / 100,
                isBond, bondInfo, factorInfo
            });
        }
        return Array.from(map.values()).filter(p => p.quantity > 0);
    },

    calculateAggregates(positions) {
        const totalInvested = positions.reduce((s, p) => s + p.investedValue, 0);
        const totalMarket = positions.reduce((s, p) => s + p.marketValue, 0);
        const totalProfit = totalMarket - totalInvested;
        const totalDividends = positions.reduce((s, p) => s + p.totalDividends, 0);
        const totalReturn = totalInvested > 0 ? (totalProfit / totalInvested) * 100 : 0;
        const yieldOnCost = totalInvested > 0 ? (totalDividends / totalInvested) * 100 : 0;
        return {
            totalInvested, totalMarket, totalProfit, totalDividends, totalReturn, yieldOnCost,
            winners: positions.filter(p => p.profit > 0).length,
            losers: positions.filter(p => p.profit < 0).length,
            totalPositions: positions.length
        };
    }
};

/* ============================================================
   MARKET SERVICE (BRAPI + BANCO CENTRAL)
   ============================================================ */
const MarketService = {
    _cache: {}, _isUpdating: false, _lastSyncAt: null, _intervalId: null,
    init(settings) {
        this._settings = settings || { provider: 'brapi', autoUpdate: true, updateInterval: 15, cacheTTL: 5, apiKey: '' };
        if (App.state.marketCache) this._cache = App.state.marketCache;
        IndexerService.init();
        this.startAutoUpdate();
    },
    stopAutoUpdate() {
        if (this._intervalId) {
            clearInterval(this._intervalId);
            this._intervalId = null;
        }
    },
    startAutoUpdate() {
        this.stopAutoUpdate();
        if (!this._settings || !this._settings.autoUpdate) return;
        const minutes = Math.max(1, parseInt(this._settings.updateInterval, 10) || CONFIG.MARKET.AUTO_UPDATE_INTERVAL);
        const intervalMs = minutes * 60 * 1000;
        this._intervalId = setInterval(() => {
            if (!navigator.onLine || this._isUpdating) return;
            if (App.portfolio.getTickers().length === 0) return;
            this.refreshAllPrices(true);
        }, intervalMs);
    },
    hasExpiredCache() {
        const tickers = App.portfolio.getTickers().filter(t => !App.state.operations.some(o => o.ticker.toUpperCase() === t && o.assetType === 'BOND'));
        if (tickers.length === 0) return false;
        const ttlMs = (this._settings.cacheTTL || 5) * 60 * 1000;
        const now = Date.now();
        return tickers.some(t => !this._cache[t] || (now - (this._cache[t].timestamp || 0) >= ttlMs));
    },
    async fetchPrice(ticker, force = false) {
        const key = ticker.toUpperCase();
        const now = Date.now();
        const ttlMs = (this._settings.cacheTTL || 5) * 60 * 1000;
        if (!force && this._cache[key] && (now - this._cache[key].timestamp < ttlMs)) {
            return this._cache[key].price;
        }
        if (!navigator.onLine) {
            return this._cache[key] ? this._cache[key].price : null;
        }
        try {
            let price = null;
            const token = (this._settings.apiKey || '').trim();
            const url = token
                ? `https://brapi.dev/api/quote/${encodeURIComponent(key)}?token=${encodeURIComponent(token)}`
                : `https://brapi.dev/api/quote/${encodeURIComponent(key)}`;
            const r = await fetch(url, { signal: AbortSignal.timeout(7000) });
            if (r.ok) {
                const d = await r.json();
                if (d.results && d.results.length > 0) price = d.results[0].regularMarketPrice || d.results[0].price || null;
            }
            if (price && price > 0) {
                this._cache[key] = { price, timestamp: Date.now() };
                App.state.marketCache = this._cache;
                App.saveData();
                return price;
            }
        } catch (e) { /* usa cache existente em caso de offline */ }
        return this._cache[key] ? this._cache[key].price : null;
    },
    async refreshSingleTicker(ticker) {
        const isBond = App.state.operations.some(o => o.ticker.toUpperCase() === ticker.toUpperCase() && o.assetType === 'BOND');
        if (isBond) { await IndexerService.recalculateTicker(ticker); return; }
        const price = await this.fetchPrice(ticker, true);
        this._lastSyncAt = new Date();
        SnapshotService.takeSnapshot();
        App.refreshAll();
        if (price > 0) App.ui.toast(`${ticker}: ${formatCurrencyPlain(price, true)}`, 'success');
        else App.ui.toast(`Sem conexão para nova cotação de ${ticker}; mantido valor atual.`, 'info');
    },
    async refreshAllPrices(silent = false) {
        if (this._isUpdating) return;
        if (!navigator.onLine) {
            if (!silent) App.ui.toast('Sem conexão com a internet. Usando cotações em cache.', 'warning');
            return;
        }
        this._isUpdating = true;
        if (!silent) App.ui.toast('Atualizando cotações e renda fixa...', 'info', 2200);
        try {
            await IndexerService.updateCache();
            const tickers = App.portfolio.getTickers();
            let okCount = 0;
            for (const t of tickers) {
                if (!navigator.onLine) break;
                const isBond = App.state.operations.some(o => o.ticker.toUpperCase() === t && o.assetType === 'BOND');
                if (isBond) { okCount++; continue; }
                const p = await this.fetchPrice(t, true);
                if (p > 0) okCount++;
                await sleep(180);
            }
            this._lastSyncAt = new Date();
            SnapshotService.takeSnapshot();
            App.saveData();
            App.refreshAll();
            if (!silent) App.ui.toast(`${okCount} ativo${okCount !== 1 ? 's' : ''} sincronizado${okCount !== 1 ? 's' : ''}!`, 'success');
        } finally {
            this._isUpdating = false;
        }
    },
    getCachedPrice(t) {
        const c = this._cache[t.toUpperCase()];
        return c ? c.price : null;
    },
    clearCache() {
        this._cache = {};
        App.state.marketCache = {};
        App.saveData();
        App.ui.toast('Cache de cotações limpo.', 'info');
    }
};

const BenchmarkService = {
    _cache: {},
    _isLoading: false,
    TTL_MS: 6 * 60 * 60 * 1000,

    init() {
        if (App.state.benchmarkCache && typeof App.state.benchmarkCache === 'object') {
            this._cache = App.state.benchmarkCache;
        }
    },

    _isFresh() {
        return !!(this._cache && this._cache.fetchedAt && (Date.now() - this._cache.fetchedAt < this.TTL_MS));
    },

    async _fetchBCBMonthly(seriesCode, startDateISO, endDateISO) {
        const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${seriesCode}/dados?dataInicial=${formatDateBR(startDateISO)}&dataFinal=${formatDateBR(endDateISO)}&formato=json`;
        const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
        if (!res.ok) throw new Error(`BCB HTTP ${res.status}`);
        const data = await res.json();
        const map = {};
        if (Array.isArray(data)) {
            data.forEach(item => {
                const parts = String(item.data || '').split('/');
                if (parts.length === 3) {
                    const ym = `${parts[2]}-${parts[1]}`;
                    const val = parseFloat(String(item.valor).replace(',', '.'));
                    if (!isNaN(val)) map[ym] = val;
                }
            });
        }
        return map;
    },

    async _fetchIbovMonthly() {
        const token = (App.state.marketSettings?.apiKey || '').trim();
        const candidates = ['^BVSP', 'BOVA11'];
        for (const sym of candidates) {
            try {
                const base = `https://brapi.dev/api/quote/${encodeURIComponent(sym)}?range=5y&interval=1mo`;
                const url = token ? `${base}&token=${encodeURIComponent(token)}` : base;
                const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
                if (!res.ok) continue;
                const d = await res.json();
                const hist = d?.results?.[0]?.historicalDataPrice;
                if (!Array.isArray(hist) || hist.length < 2) continue;
                const map = {};
                hist.forEach(pt => {
                    if (!pt || !pt.date || !pt.close || pt.close <= 0) return;
                    const dt = new Date(pt.date * 1000);
                    const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
                    map[ym] = pt.close;
                });
                if (Object.keys(map).length >= 2) {
                    return { map, source: sym };
                }
            } catch (e) { /* tenta próximo candidato */ }
        }
        return { map: {}, source: '' };
    },

    async ensureLoaded(force = false) {
        this.init();
        if (!force && this._isFresh() && (this._cache.selic || this._cache.ipca || this._cache.ibov)) {
            return this._cache;
        }
        if (this._isLoading || !navigator.onLine) return this._cache;
        this._isLoading = true;
        try {
            const endISO = getTodayISO();
            const startDt = new Date();
            startDt.setFullYear(startDt.getFullYear() - 5);
            const startISO = formatDateISO(startDt.getFullYear(), startDt.getMonth(), 1);

            const [selicRes, ipcaRes, ibovRes] = await Promise.allSettled([
                this._fetchBCBMonthly('4390', startISO, endISO),
                this._fetchBCBMonthly('433', startISO, endISO),
                this._fetchIbovMonthly()
            ]);

            const next = {
                selic: (selicRes.status === 'fulfilled' && Object.keys(selicRes.value).length) ? selicRes.value : (this._cache.selic || {}),
                ipca: (ipcaRes.status === 'fulfilled' && Object.keys(ipcaRes.value).length) ? ipcaRes.value : (this._cache.ipca || {}),
                ibov: (ibovRes.status === 'fulfilled' && Object.keys(ibovRes.value.map).length) ? ibovRes.value.map : (this._cache.ibov || {}),
                ibovSource: (ibovRes.status === 'fulfilled' && ibovRes.value.source) ? ibovRes.value.source : (this._cache.ibovSource || '^BVSP'),
                fetchedAt: Date.now()
            };
            this._cache = next;
            App.state.benchmarkCache = next;
            App.saveData();
            return next;
        } finally {
            this._isLoading = false;
        }
    },

    getCumulativeFactors(monthsList) {
        const selicMap = this._cache?.selic || {};
        const ipcaMap = this._cache?.ipca || {};
        const ibovMap = this._cache?.ibov || {};
        const selicFactors = [], ipcaFactors = [], ibovFactors = [];
        let fSelic = 1, fIpca = 1;
        let baseIbov = null, lastIbov = null;

        monthsList.forEach((ym, idx) => {
            if (idx > 0) {
                if (typeof selicMap[ym] === 'number' && !isNaN(selicMap[ym])) fSelic *= (1 + selicMap[ym] / 100);
                if (typeof ipcaMap[ym] === 'number' && !isNaN(ipcaMap[ym])) fIpca *= (1 + ipcaMap[ym] / 100);
            }
            selicFactors.push(fSelic);
            ipcaFactors.push(fIpca);

            if (typeof ibovMap[ym] === 'number' && ibovMap[ym] > 0) {
                if (baseIbov === null) baseIbov = ibovMap[ym];
                lastIbov = ibovMap[ym];
            }
            ibovFactors.push(baseIbov && lastIbov ? (lastIbov / baseIbov) : null);
        });

        return {
            selic: selicFactors,
            ipca: ipcaFactors,
            ibov: ibovFactors,
            hasSelic: Object.keys(selicMap).length > 0,
            hasIpca: Object.keys(ipcaMap).length > 0,
            hasIbov: baseIbov !== null
        };
    }
};

const SnapshotService = {
    takeSnapshot() {
        const positions = PositionEngine.calculatePositions(App.state.operations, App.portfolio.getCurrentPrices());
        const ag = PositionEngine.calculateAggregates(positions);
        const equity = Math.round((ag.totalMarket + ag.totalDividends) * 100) / 100;
        const invested = Math.round((ag.totalInvested || 0) * 100) / 100;
        const today = getTodayISO();
        const idx = App.state.dailySnapshots.findIndex(s => s.date === today);
        if (idx !== -1) {
            App.state.dailySnapshots[idx].equity = equity;
            App.state.dailySnapshots[idx].invested = invested;
        } else {
            App.state.dailySnapshots.push({ date: today, equity, invested });
        }
        if (App.state.dailySnapshots.length > 365) App.state.dailySnapshots = App.state.dailySnapshots.slice(-365);
        App.saveData();
    },
    getHistory(days = 365) {
        const cut = new Date(); cut.setDate(cut.getDate() - days);
        const cutStr = parseDateToISO(cut);
        return (App.state.dailySnapshots || []).filter(s => s.date >= cutStr).sort((a, b) => a.date.localeCompare(b.date));
    },
    getMonthlyReturns() {
        const h = this.getHistory(365), monthly = {};
        h.forEach(s => { const m = s.date.substring(0, 7); if (!monthly[m]) monthly[m] = []; monthly[m].push(s.equity); });
        const r = {}; let prev = null;
        Object.keys(monthly).sort().forEach(m => {
            const last = monthly[m][monthly[m].length - 1];
            r[m] = prev !== null && prev > 0 ? Math.round(((last - prev) / prev) * 10000) / 100 : 0;
            prev = last;
        });
        return r;
    },
    getAnnualReturns() {
        const h = this.getHistory(365 * 5), yearly = {};
        h.forEach(s => { const y = s.date.substring(0, 4); if (!yearly[y]) yearly[y] = []; yearly[y].push(s.equity); });
        const r = {}; let prev = null;
        Object.keys(yearly).sort().forEach(y => {
            const last = yearly[y][yearly[y].length - 1];
            r[y] = prev !== null && prev > 0 ? Math.round(((last - prev) / prev) * 10000) / 100 : 0;
            prev = last;
        });
        return r;
    }
};

/* ============================================================
   CONTROLE REAL DE SALDO POR CONTA
   ============================================================ */
const AccountService = {
    getAccounts() {
        return (App.state.accounts && App.state.accounts.length) ? App.state.accounts : getDefaultAccountsClone();
    },
    isInvestmentAccount(name) {
        return String(name || '').trim().toLowerCase() === 'investimentos';
    },
    getAccountIcon(name) {
        const n = String(name || '').toLowerCase();
        if (n.includes('corrente') || n.includes('banco')) return 'fa-building-columns';
        if (n.includes('poupan')) return 'fa-piggy-bank';
        if (n.includes('dinheiro') || n.includes('carteira')) return 'fa-money-bill-wave';
        if (n.includes('invest')) return 'fa-chart-line';
        return 'fa-wallet';
    },
    getAccountBalance(accountName) {
        let balance = 0;
        (App.state.transactions || []).forEach(t => {
            const val = parseFloat(t.valor) || 0;
            if (t.tipo === 'transferencia') {
                const origem = t.contaOrigem || t.conta;
                const destino = t.contaDestino;
                if (origem === accountName) balance -= val;
                if (destino === accountName) balance += val;
            } else if (!t.cardId && t.conta === accountName) {
                if (t.tipo === 'entrada') balance += val;
                else if (t.tipo === 'saida') balance -= val;
            }
        });
        return Math.round(balance * 100) / 100;
    },
    getAllBalances() {
        return this.getAccounts().map(name => ({
            name,
            balance: this.getAccountBalance(name),
            isInvestmentAccount: this.isInvestmentAccount(name),
            icon: this.getAccountIcon(name)
        }));
    },
    getTotalCashBalance() {
        return Math.round(
            this.getAllBalances()
                .filter(a => !a.isInvestmentAccount)
                .reduce((s, a) => s + a.balance, 0) * 100
        ) / 100;
    }
};

/* ============================================================
   APLICAÇÃO PRINCIPAL (APP)
   ============================================================ */
const App = {
    state: {
        transactions: [], goals: [], budgets: [], cards: [],
        operations: [], dividends: [], dailySnapshots: [],
        categories: getDefaultCategoriesClone(),
        accounts: getDefaultAccountsClone(),
        lastBackupDate: null,
        theme: 'light', privacyMode: false, passiveIncomeGoal: 800,
        assetScores: {}, customFundamentals: {},
        currentScreen: 'dashboard', dashboardFilter: 'month',
        dashboardCustomStart: '', dashboardCustomEnd: '',
        marketCache: {}, marketSettings: { provider: 'brapi', autoUpdate: true, updateInterval: 15, cacheTTL: 5, apiKey: '' },
        quickEntrySettings: { defaultExpenseAccount: '', defaultIncomeAccount: '', autoSuggestCategory: true },
        indexerCache: {},
        benchmarkCache: {}
    },

    monthSelector: {
        dashboardYM: null,
        dashboardLockedToMonth: false,
        txYM: getCurrentYearMonth(),
        txShowAllMonths: false,

        stepDashboardMonth(delta) {
            const base = this.dashboardYM || getCurrentYearMonth();
            this.dashboardYM = shiftYearMonth(base, delta);
            this.dashboardLockedToMonth = true;
            const [y, m] = this.dashboardYM.split('-').map(Number);
            const lastDay = new Date(y, m, 0).getDate();
            App.state.dashboardFilter = 'custom';
            App.state.dashboardCustomStart = formatDateISO(y, m - 1, 1);
            App.state.dashboardCustomEnd = formatDateISO(y, m - 1, lastDay);
            const sel = document.getElementById('dashboardFilter');
            if (sel) sel.value = 'custom';
            const customBox = document.getElementById('customPeriodContainer');
            if (customBox) customBox.style.display = 'none';
            App.refreshAll();
        },

        resetDashboardMonth() {
            this.dashboardYM = null;
            this.dashboardLockedToMonth = false;
            App.state.dashboardFilter = 'month';
            App.state.dashboardCustomStart = '';
            App.state.dashboardCustomEnd = '';
            const sel = document.getElementById('dashboardFilter');
            if (sel) sel.value = 'month';
            const customBox = document.getElementById('customPeriodContainer');
            if (customBox) customBox.style.display = 'none';
            App.refreshAll();
        },

        stepTxMonth(delta) {
            this.txYM = shiftYearMonth(this.txYM || getCurrentYearMonth(), delta);
            this.txShowAllMonths = false;
            App.transactions.refresh();
        },

        toggleTxAllMonths() {
            this.txShowAllMonths = !this.txShowAllMonths;
            App.transactions.refresh();
        },

        getMonthStats(ym) {
            const targetYM = ym || getCurrentYearMonth();
            const monthTxs = (App.state.transactions || []).filter(t =>
                !isInvoicePaymentTx(t) && t.data && t.data.startsWith(targetYM)
            );
            const receitas = monthTxs.filter(t => t.tipo === 'entrada').reduce((s, t) => s + (t.valor || 0), 0);
            const despesas = monthTxs.filter(t => t.tipo === 'saida').reduce((s, t) => s + (t.valor || 0), 0);
            return {
                ym: targetYM,
                label: formatYearMonthLabel(targetYM),
                receitas,
                despesas,
                saldo: receitas - despesas
            };
        },

        renderSummaryStrip(containerId, ym) {
            const box = document.getElementById(containerId);
            if (!box) return;
            const st = this.getMonthStats(ym);
            box.innerHTML = `
                <div class="month-summary-cell">
                    <span class="month-summary-title">Receitas (${st.label})</span>
                    <span class="month-summary-val amount-positive">${formatCurrency(st.receitas)}</span>
                </div>
                <div class="month-summary-cell">
                    <span class="month-summary-title">Despesas (${st.label})</span>
                    <span class="month-summary-val amount-negative">${formatCurrency(st.despesas)}</span>
                </div>
                <div class="month-summary-cell">
                    <span class="month-summary-title">Saldo (${st.label})</span>
                    <span class="month-summary-val ${st.saldo >= 0 ? 'amount-positive' : 'amount-negative'}">${formatCurrency(st.saldo)}</span>
                </div>`;
        },

        renderDashboardControls() {
            const activeYM = this.dashboardYM || getCurrentYearMonth();
            const lbl = document.getElementById('dashMonthLabel');
            if (lbl) lbl.textContent = formatYearMonthLabel(activeYM);
            const resetBtn = document.getElementById('dashMonthReset');
            if (resetBtn) resetBtn.style.display = this.dashboardLockedToMonth ? 'inline-flex' : 'none';
            this.renderSummaryStrip('dashMonthSummary', activeYM);
        },

        renderTxControls() {
            const activeYM = this.txYM || getCurrentYearMonth();
            const lbl = document.getElementById('txMonthLabel');
            if (lbl) lbl.textContent = this.txShowAllMonths ? `Todos (${formatYearMonthLabel(activeYM)})` : formatYearMonthLabel(activeYM);
            const allBtn = document.getElementById('txMonthShowAllBtn');
            if (allBtn) allBtn.classList.toggle('active', !!this.txShowAllMonths);
            this.renderSummaryStrip('txMonthSummary', activeYM);
        }
    },

    backupReminder: {
        _dismissedForSession: false,
        getStatus() {
            const last = App.state.lastBackupDate;
            if (!last) {
                return { due: true, neverDone: true, daysAgo: null };
            }
            const parsed = new Date(last);
            if (isNaN(parsed.getTime())) {
                return { due: true, neverDone: true, daysAgo: null };
            }
            const diffDays = Math.floor((Date.now() - parsed.getTime()) / (1000 * 60 * 60 * 24));
            return {
                due: diffDays >= CONFIG.BACKUP_REMINDER_DAYS,
                neverDone: false,
                daysAgo: Math.max(0, diffDays)
            };
        },
        dismiss() {
            this._dismissedForSession = true;
            this.render();
        },
        render() {
            const banner = document.getElementById('backupReminderBanner');
            if (!banner) return;
            const st = this.getStatus();
            if (this._dismissedForSession || !st.due) {
                banner.style.display = 'none';
                banner.innerHTML = '';
                return;
            }
            const msg = st.neverDone
                ? 'Você ainda não realizou nenhum backup (.json) dos seus dados financeiros.'
                : `Faz <strong>${st.daysAgo} dias</strong> desde o seu último backup (.json) (lembrete a cada ${CONFIG.BACKUP_REMINDER_DAYS} dias).`;

            banner.style.display = 'flex';
            banner.innerHTML = `
                <div class="backup-reminder-text">
                    <i class="fas fa-shield-halved"></i>
                    <span>${msg}</span>
                </div>
                <div class="backup-reminder-actions">
                    <button type="button" class="btn btn-primary btn-sm" onclick="App.reports.exportJSON()">
                        <i class="fas fa-download"></i> Baixar Backup (.json)
                    </button>
                    <button type="button" class="btn btn-ghost btn-sm" onclick="App.backupReminder.dismiss()" title="Ocultar por agora">
                        <i class="fas fa-times"></i>
                    </button>
                </div>`;
        }
    },

    init() {
        this.loadData();
        MarketService.init(this.state.marketSettings);
        this.applyTheme();
        this.applyPrivacy();
        this.bindEvents();
        this.navigate('dashboard');

        if (this.state.marketSettings.autoUpdate && navigator.onLine && MarketService.hasExpiredCache()) {
            setTimeout(() => {
                if (navigator.onLine && this.state.marketSettings.autoUpdate) {
                    MarketService.refreshAllPrices(true);
                }
            }, 1500);
        }
    },

    loadData() {
        let data = StorageManager.load(CONFIG.STORAGE_KEY);
        if (data) {
            const prevVersion = data.schemaVersion || 0;
            const migrated = migrateState(data);
            Object.assign(this.state, migrated);
            if (prevVersion < CONFIG.SCHEMA_VERSION) {
                this.saveData();
            }
        }
        StorageManager.backup(CONFIG.STORAGE_KEY);
    },

    saveData() {
        StorageManager.backup(CONFIG.STORAGE_KEY);
        const payload = {
            transactions: this.state.transactions,
            goals: this.state.goals,
            budgets: this.state.budgets,
            cards: this.state.cards,
            operations: this.state.operations,
            dividends: this.state.dividends,
            dailySnapshots: this.state.dailySnapshots,
            categories: this.state.categories,
            accounts: this.state.accounts,
            lastBackupDate: this.state.lastBackupDate,
            theme: this.state.theme,
            privacyMode: this.state.privacyMode,
            passiveIncomeGoal: this.state.passiveIncomeGoal,
            assetScores: this.state.assetScores,
            customFundamentals: this.state.customFundamentals,
            marketCache: this.state.marketCache,
            marketSettings: this.state.marketSettings,
            quickEntrySettings: this.state.quickEntrySettings,
            indexerCache: this.state.indexerCache,
            benchmarkCache: this.state.benchmarkCache,
            schemaVersion: CONFIG.SCHEMA_VERSION
        };
        let res = StorageManager.save(CONFIG.STORAGE_KEY, payload);
        if (!res.ok && res.isQuotaError) {
            const leanPayload = { ...payload, marketCache: {}, indexerCache: {}, benchmarkCache: {} };
            res = StorageManager.save(CONFIG.STORAGE_KEY, leanPayload);
            if (!res.ok && this.ui && typeof this.ui.toast === 'function') {
                this.ui.toast('Espaço local cheio. Exporte um backup JSON em Configurações.', 'error', 6000);
            }
        }
        return res.ok;
    },

    applyTheme() {
        document.body.setAttribute('data-theme', this.state.theme);
        const icon = document.querySelector('#btnToggleTheme i');
        const label = document.querySelector('#btnToggleTheme .nav-label');
        if (icon) icon.className = this.state.theme === 'dark' ? 'fas fa-sun' : 'fas fa-moon';
        if (label) label.textContent = this.state.theme === 'dark' ? 'Tema Claro' : 'Tema Escuro';
    },

    toggleTheme() {
        this.state.theme = this.state.theme === 'light' ? 'dark' : 'light';
        this.applyTheme();
        this.saveData();
        this.refreshAll();
    },

    applyPrivacy() {
        document.body.classList.toggle('privacy-mode', !!this.state.privacyMode);
        const lbl = document.getElementById('privacyLabel');
        const ic = document.querySelector('#btnTogglePrivacy i');
        if (lbl) lbl.textContent = this.state.privacyMode ? 'Mostrar Valores' : 'Ocultar Valores';
        if (ic) ic.className = this.state.privacyMode ? 'fas fa-eye' : 'fas fa-eye-slash';
    },

    togglePrivacy() {
        this.state.privacyMode = !this.state.privacyMode;
        this.applyPrivacy();
        this.saveData();
        this.refreshAll();
    },

    bindEvents() {
        const sidebar = document.getElementById('sidebar');
        const mobileBtn = document.getElementById('mobileMenuBtn');
        const backdrop = document.getElementById('mobileSidebarBackdrop');
        const closeMobileSidebar = () => {
            sidebar?.classList.remove('mobile-open');
            backdrop?.classList.remove('active');
        };
        const openMobileSidebar = () => {
            sidebar?.classList.remove('collapsed');
            sidebar?.classList.add('mobile-open');
            backdrop?.classList.add('active');
        };
        this.openMobileSidebar = openMobileSidebar;
        this.closeMobileSidebar = closeMobileSidebar;
        const sidebarToggleBtn = document.getElementById('sidebarToggle');
        sidebarToggleBtn?.addEventListener('click', () => {
            if (window.innerWidth <= 768) {
                closeMobileSidebar();
                return;
            }
            const isCollapsed = sidebar.classList.toggle('collapsed');
            sidebarToggleBtn.setAttribute('aria-label', isCollapsed ? 'Expandir menu' : 'Recolher menu');
            sidebarToggleBtn.setAttribute('title', isCollapsed ? 'Expandir menu' : 'Recolher menu');
            setTimeout(() => {
                if (App.charts && App.charts.instances) {
                    Object.values(App.charts.instances).forEach(ch => { try { ch?.resize(); } catch (e) {} });
                }
            }, 280);
        });
        mobileBtn?.addEventListener('click', () => {
            if (sidebar.classList.contains('mobile-open')) closeMobileSidebar();
            else openMobileSidebar();
        });
        backdrop?.addEventListener('click', closeMobileSidebar);
        document.querySelectorAll('.nav-item[data-screen]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.navigate(btn.getAttribute('data-screen'));
                closeMobileSidebar();
            });
        });
        window.addEventListener('resize', () => {
            if (window.innerWidth > 768) closeMobileSidebar();
            this._applyMobileOverviewOrder();
        });
        document.getElementById('btnToggleTheme')?.addEventListener('click', () => this.toggleTheme());
        document.getElementById('btnSearchToggle')?.addEventListener('click', () => {
            const f = document.getElementById('transactionFilters');
            f.style.display = f.style.display === 'none' ? 'block' : 'none';
        });
        document.querySelector('#screen-transactions table thead')?.addEventListener('click', (e) => {
            const th = e.target.closest('th[data-sort]');
            if (th) this.transactions.sortBy(th.getAttribute('data-sort'));
        });
        document.addEventListener('click', (e) => {
            const tabBtn = e.target.closest('.portfolio-tab-btn');
            if (tabBtn && tabBtn.getAttribute('data-tab')) this.portfolio.switchTab(tabBtn.getAttribute('data-tab'));
        });
        document.getElementById('dashboardFilter')?.addEventListener('change', (e) => {
            this.state.dashboardFilter = e.target.value;
            if (e.target.value !== 'custom') {
                this.monthSelector.dashboardLockedToMonth = false;
                this.monthSelector.dashboardYM = null;
            }
            const customBox = document.getElementById('customPeriodContainer');
            if (customBox) customBox.style.display = (e.target.value === 'custom' && !this.monthSelector.dashboardLockedToMonth) ? 'flex' : 'none';
            if (e.target.value === 'custom' && !this.state.dashboardCustomStart) {
                const now = new Date();
                this.state.dashboardCustomStart = formatDateISO(now.getFullYear(), now.getMonth(), 1);
                this.state.dashboardCustomEnd = parseDateToISO(now);
                document.getElementById('dashboardCustomStart').value = this.state.dashboardCustomStart;
                document.getElementById('dashboardCustomEnd').value = this.state.dashboardCustomEnd;
            }
            this.refreshAll();
        });
        document.getElementById('applyCustomPeriod')?.addEventListener('click', () => {
            const s = document.getElementById('dashboardCustomStart').value;
            const end = document.getElementById('dashboardCustomEnd').value;
            if (!s || !end || s > end) { this.ui.toast('Verifique o intervalo de datas.', 'error'); return; }
            this.monthSelector.dashboardLockedToMonth = false;
            this.monthSelector.dashboardYM = s.substring(0, 7);
            this.state.dashboardCustomStart = s;
            this.state.dashboardCustomEnd = end;
            this.refreshAll();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') this.ui.closeModal();
        });
    },

    _syncBottomNav(screen) {
        document.querySelectorAll('.bottom-nav-btn[data-bnav]').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-bnav') === screen);
        });
    },

    _resizeAllCharts() {
        Object.values(this.charts?.instances || {}).forEach(ch => {
            if (ch && typeof ch.resize === 'function') ch.resize();
        });
    },

    _applyMobileOverviewOrder() {
        const dash = document.getElementById('screen-dashboard');
        if (!dash) return;
        const header = dash.querySelector('.content-header');
        const monthSummary = document.getElementById('dashMonthSummary');
        const accountsCard = document.getElementById('widgetAccountsBalance');
        const budgetMobileCard = document.getElementById('mobileBudgetOverviewCard');
        const billsCard = document.getElementById('widgetUpcomingBills');
        const recentRow = document.getElementById('dashboardRecentGoalsRow');
        const chartsDetails = document.getElementById('mobileChartsDetails');
        const metricsGrid = document.getElementById('dashboardMetrics');
        const portfolioCard = document.getElementById('widgetPortfolio');

        if (!header) return;
        if (window.innerWidth <= 768) {
            const ordered = [monthSummary, accountsCard, budgetMobileCard, billsCard, recentRow, chartsDetails, metricsGrid, portfolioCard].filter(Boolean);
            ordered.forEach(el => dash.appendChild(el));
        } else {
            const desktopOrdered = [monthSummary, metricsGrid, accountsCard, billsCard, chartsDetails, recentRow, budgetMobileCard, portfolioCard].filter(Boolean);
            desktopOrdered.forEach(el => dash.appendChild(el));
        }
    },

    navigate(screen) {
        this.state.currentScreen = screen;
        if (typeof this.closeMobileSidebar === 'function') this.closeMobileSidebar();
        document.querySelectorAll('.nav-item[data-screen]').forEach(item => {
            item.classList.toggle('active', item.getAttribute('data-screen') === screen);
        });
        this._syncBottomNav(screen);
        document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
        document.getElementById(`screen-${screen}`)?.classList.add('active');
        this.refreshAll();
    },

    refreshAll() {
        this.backupReminder.render();
        switch (this.state.currentScreen) {
            case 'dashboard': this.dashboard.refresh(); break;
            case 'transactions': this.transactions.refresh(); break;
            case 'budget': this.budget.refresh(); break;
            case 'investments': this.portfolio.refresh(); break;
            case 'goals': this.goals.refresh(); break;
            case 'cards': this.cards.refresh(); break;
            case 'reports': this.reports.refresh(); break;
            case 'settings': this.settings.refresh(); break;
        }
    },

    ui: {
        toast(msg, type = 'info', duration = 3000) {
            const c = document.getElementById('toastContainer');
            if (!c) return;
            const icons = { success: 'fa-check-circle', error: 'fa-exclamation-circle', warning: 'fa-exclamation-triangle', info: 'fa-info-circle' };
            const el = document.createElement('div');
            el.className = `toast toast-${type}`;
            el.innerHTML = `<i class="fas ${icons[type] || icons.info}"></i> <span>${msg}</span>`;
            el.onclick = () => el.remove();
            c.appendChild(el);
            setTimeout(() => el.remove(), duration);
        },
        _lockedScrollY: 0,
        openModal(title, bodyHtml, footerHtml = '', size = '') {
            const c = document.getElementById('modalContainer');
            if (!document.body.classList.contains('modal-open')) {
                this._lockedScrollY = window.scrollY || window.pageYOffset || 0;
                document.body.style.top = `-${this._lockedScrollY}px`;
                document.body.classList.add('modal-open');
            }
            c.innerHTML = `
                <div class="modal-overlay" onclick="App.ui.closeModal()">
                    <div class="modal ${size === 'lg' ? 'modal-lg' : ''}" onclick="event.stopPropagation()" role="dialog" aria-modal="true">
                        <div class="modal-header">
                            <span class="modal-title">${title}</span>
                            <button class="modal-close" onclick="App.ui.closeModal()" aria-label="Fechar">&times;</button>
                        </div>
                        <div class="modal-body">${bodyHtml}</div>
                        ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
                    </div>
                </div>`;
            if (window.innerWidth > 768) {
                setTimeout(() => c.querySelector('input:not([type="hidden"]), select, textarea')?.focus(), 80);
            }
        },
        closeModal() {
            const c = document.getElementById('modalContainer');
            if (c) c.innerHTML = '';
            if (document.body.classList.contains('modal-open')) {
                document.body.classList.remove('modal-open');
                document.body.style.top = '';
                window.scrollTo(0, this._lockedScrollY || 0);
            }
            if (App.portfolio) App.portfolio._editingOpId = null;
            if (App.transactions) App.transactions._editingInstallment = false;
        },
        confirm(message, onConfirm) {
            this.openModal(
                'Confirmação',
                `<p>${message}</p>`,
                `<button class="btn btn-ghost" onclick="App.ui.closeModal()">Cancelar</button><button class="btn btn-danger" id="btnConfirmYes">Confirmar</button>`
            );
            document.getElementById('btnConfirmYes').onclick = () => { this.closeModal(); if (onConfirm) onConfirm(); };
        }
    },

    /* ============================================================
       MÉTRICAS
       ============================================================ */
    metrics: {
        getFilteredTransactions() {
            const now = new Date();
            let start, end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
            switch (App.state.dashboardFilter) {
                case 'today': start = new Date(now.getFullYear(), now.getMonth(), now.getDate()); break;
                case 'week': start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay()); break;
                case 'year': start = new Date(now.getFullYear(), 0, 1); break;
                case 'last6': start = new Date(now.getFullYear(), now.getMonth() - 5, 1); break;
                case 'custom':
                    start = App.state.dashboardCustomStart ? parseDate(App.state.dashboardCustomStart) : new Date(now.getFullYear(), now.getMonth(), 1);
                    end = App.state.dashboardCustomEnd ? new Date(parseDate(App.state.dashboardCustomEnd).getTime() + 86399999) : end;
                    break;
                default: start = new Date(now.getFullYear(), now.getMonth(), 1);
            }
            return App.state.transactions.filter(t => {
                if (isInvoicePaymentTx(t)) return false;
                const d = parseDate(t.data);
                return d >= start && d <= end;
            });
        },
        getMonthlyTransactions() {
            const now = new Date(), start = new Date(now.getFullYear(), now.getMonth(), 1);
            return App.state.transactions.filter(t => !isInvoicePaymentTx(t) && parseDate(t.data) >= start && parseDate(t.data) <= now);
        },
        totalEntradas(txs) { return txs.filter(t => t.tipo === 'entrada').reduce((s, t) => s + t.valor, 0); },
        totalSaidas(txs) { return txs.filter(t => t.tipo === 'saida').reduce((s, t) => s + t.valor, 0); },
        patrimonioTotal() {
            const cashBalance = AccountService.getTotalCashBalance();
            const ag = PositionEngine.calculateAggregates(App.portfolio.getPositions());
            const openCards = getTotalOpenInvoices();
            return Math.round((cashBalance + ag.totalMarket - openCards) * 100) / 100;
        }
    },

    /* ============================================================
       DASHBOARD
       ============================================================ */
    dashboard: {
        refresh() {
            App.monthSelector.renderDashboardControls();
            const filtered = App.metrics.getFilteredTransactions();
            const entradas = App.metrics.totalEntradas(filtered);
            const saidas = App.metrics.totalSaidas(filtered);
            const saldo = entradas - saidas;
            const ag = PositionEngine.calculateAggregates(App.portfolio.getPositions());
            const patrimonio = App.metrics.patrimonioTotal();
            const freeCash = AccountService.getTotalCashBalance();
            const openInvoices = getTotalOpenInvoices();

            const labelsMap = { today: 'Hoje', week: 'Esta semana', month: 'Este mês', year: 'Este ano', last6: 'Últimos 6 meses', custom: 'Personalizado' };
            const pLabel = App.state.dashboardFilter === 'custom' && App.state.dashboardCustomStart
                ? `${formatDateBR(App.state.dashboardCustomStart)} até ${formatDateBR(App.state.dashboardCustomEnd)}`
                : (labelsMap[App.state.dashboardFilter] || 'Este mês');

            document.getElementById('dashboardDateRange').textContent = `Resumo financeiro · ${pLabel}`;
            document.getElementById('chartPizzaPeriod').textContent = pLabel;
            document.getElementById('chartBarrasPeriod').textContent = pLabel;
            document.getElementById('chartMonthlyPeriod').textContent = App.state.dashboardFilter === 'custom' ? pLabel : 'Últimos 6 meses';

            document.getElementById('dashboardMetrics').innerHTML = `
                <div class="metric-card"><div class="metric-top"><span class="metric-label">Patrimônio Total</span><div class="metric-icon purple"><i class="fas fa-landmark"></i></div></div><div class="metric-value">${formatCurrency(patrimonio)}</div></div>
                <div class="metric-card"><div class="metric-top"><span class="metric-label">Saldo Livre em Contas</span><div class="metric-icon green"><i class="fas fa-building-columns"></i></div></div><div class="metric-value ${freeCash >= 0 ? 'amount-positive' : 'amount-negative'}">${formatCurrency(freeCash)}</div><div class="metric-change">Contas à vista / poupança</div></div>
                <div class="metric-card"><div class="metric-top"><span class="metric-label">Faturas em Aberto</span><div class="metric-icon red"><i class="fas fa-credit-card"></i></div></div><div class="metric-value amount-negative">${formatCurrency(openInvoices)}</div><div class="metric-change">${(App.state.cards || []).length} cartão(ões)</div></div>
                <div class="metric-card"><div class="metric-top"><span class="metric-label">Carteira Investida</span><div class="metric-icon blue"><i class="fas fa-chart-line"></i></div></div><div class="metric-value">${formatCurrency(ag.totalMarket)}</div><div class="metric-change ${ag.totalReturn >= 0 ? 'positive' : 'negative'}">${ag.totalReturn >= 0 ? '+' : ''}${formatPercent(ag.totalReturn)}</div></div>
                <div class="metric-card"><div class="metric-top"><span class="metric-label">Saldo do Período</span><div class="metric-icon purple"><i class="fas fa-wallet"></i></div></div><div class="metric-value">${formatCurrency(saldo)}</div></div>
                <div class="metric-card"><div class="metric-top"><span class="metric-label">Receitas / Despesas</span><div class="metric-icon green"><i class="fas fa-scale-balanced"></i></div></div><div class="metric-value" style="font-size:var(--font-size-md);">${formatCurrency(entradas)} <span class="text-muted">/</span> <span class="amount-negative">${formatCurrency(saidas)}</span></div></div>`;

            this.renderAccountsBalance();
            this.renderMobileBudgetOverview();
            this.renderUpcomingBills();
            App._applyMobileOverviewOrder();
            App.charts.renderPizza(filtered);
            App.charts.renderBarras(filtered);
            App.charts.renderLinha();
            App.charts.renderCardUsage();
            App.charts.renderMonthlySpending();
            this.renderRecentTransactions();
            this.renderGoalsWidget();
            this.renderPortfolioWidget();
        },

        renderMobileBudgetOverview() {
            const box = document.getElementById('mobileBudgetOverviewBody');
            if (!box) return;
            const now = new Date();
            const budgets = (App.state.budgets || []).filter(b => b.mes === now.getMonth() && b.ano === now.getFullYear());
            const mt = App.metrics.getMonthlyTransactions();
            const totalLim = budgets.reduce((s, b) => s + (b.limite || 0), 0);
            const totalGasto = App.metrics.totalSaidas(mt);

            if (totalLim <= 0) {
                box.innerHTML = `
                    <div class="flex-between" style="font-size:var(--font-size-xs);">
                        <span class="text-muted">Gasto no mês: <strong class="font-mono amount-negative">${formatCurrency(totalGasto)}</strong> · Sem limite definido</span>
                        <button type="button" class="btn btn-ghost btn-sm" onclick="App.navigate('budget')">Definir</button>
                    </div>`;
                return;
            }
            const pctRaw = Math.round((totalGasto / totalLim) * 100);
            const pctBar = Math.min(100, Math.max(0, pctRaw));
            const cls = pctRaw > 100 ? 'danger' : (pctRaw >= 80 ? 'warning' : 'safe');
            box.innerHTML = `
                <div class="flex-between" style="font-size:var(--font-size-xs);">
                    <span><strong class="font-mono">${formatCurrency(totalGasto)}</strong> <span class="text-muted">de</span> <strong class="font-mono">${formatCurrency(totalLim)}</strong></span>
                    <span class="badge badge-${pctRaw > 100 ? 'danger' : (pctRaw >= 80 ? 'warning' : 'success')}">${pctRaw}%</span>
                </div>
                <div class="progress-bar-container" style="height:9px;"><div class="progress-bar-fill ${cls}" style="width:${pctBar}%"></div></div>`;
        },

        renderAccountsBalance() {
            const grid = document.getElementById('accountsBalanceGrid');
            const totalEl = document.getElementById('accountsTotalBalance');
            const summaryBar = document.getElementById('cashVsCardsSummaryBar');
            if (!grid) return;

            const balances = AccountService.getAllBalances();
            const totalCash = AccountService.getTotalCashBalance();
            const openInvoices = getTotalOpenInvoices();

            if (totalEl) {
                totalEl.innerHTML = `Saldo Livre em Contas: <strong class="${totalCash >= 0 ? 'amount-positive' : 'amount-negative'}">${formatCurrency(totalCash)}</strong> · Faturas em Aberto: <strong class="amount-negative">${formatCurrency(openInvoices)}</strong>`;
            }

            if (summaryBar) {
                summaryBar.innerHTML = `
                    <div class="cash-vs-card-box free-cash">
                        <div>
                            <div class="cash-vs-label"><i class="fas fa-wallet"></i> Saldo Livre em Contas</div>
                            <div class="cash-vs-sub">Disponível nas contas (exclui Investimentos)</div>
                        </div>
                        <div class="cash-vs-amount ${totalCash >= 0 ? 'amount-positive' : 'amount-negative'}">${formatCurrency(totalCash)}</div>
                    </div>
                    <div class="cash-vs-card-box open-invoices">
                        <div>
                            <div class="cash-vs-label"><i class="fas fa-credit-card"></i> Faturas em Aberto</div>
                            <div class="cash-vs-sub">Saldo devedor total nos cartões de crédito</div>
                        </div>
                        <div class="cash-vs-amount amount-negative">${formatCurrency(openInvoices)}</div>
                    </div>`;
            }

            if (balances.length === 0) {
                grid.innerHTML = '<p class="text-muted text-sm">Nenhuma conta cadastrada.</p>';
                return;
            }

            grid.innerHTML = balances.map(acc => {
                const valCls = acc.isInvestmentAccount ? 'text-accent' : (acc.balance >= 0 ? 'amount-positive' : 'amount-negative');
                const note = acc.isInvestmentAccount ? '<span class="account-balance-note">Transferido p/ aportes (não duplica carteira)</span>' : '';
                return `<div class="account-balance-item ${acc.isInvestmentAccount ? 'is-inv' : ''}">
                    <div class="account-balance-icon"><i class="fas ${acc.icon}"></i></div>
                    <div class="account-balance-info">
                        <div class="account-balance-name">${sanitizeInput(acc.name)}</div>
                        <div class="account-balance-value ${valCls}">${formatCurrency(acc.balance)}</div>
                        ${note}
                    </div>
                </div>`;
            }).join('');
        },

        renderUpcomingBills() {
            const box = document.getElementById('upcomingBillsList');
            const countEl = document.getElementById('billsCount');
            const reminders = RecurringService.getAllReminders();
            const pending = reminders.filter(r => !(r.paid === true || (r.type === 'card' && r.value <= 0)));
            const done = reminders.filter(r => r.paid === true || (r.type === 'card' && r.value <= 0));

            if (countEl) {
                const totPend = pending.reduce((s, r) => s + (r.value || 0), 0);
                countEl.innerHTML = pending.length > 0
                    ? `<span style="color:var(--danger);font-weight:700;">${pending.length} pendente${pending.length !== 1 ? 's' : ''}</span> · ${formatCurrency(totPend)}`
                    : `<span style="color:var(--success);font-weight:700;">✓ Tudo em dia</span>`;
            }

            if (reminders.length === 0) {
                box.innerHTML = `<div class="empty-state" style="padding:20px;"><i class="fas fa-check-circle" style="color:var(--success);"></i><p>Nenhuma conta ou fatura pendente.</p></div>`;
                return;
            }

            const renderRow = (r) => {
                const isDone = r.paid === true || (r.type === 'card' && r.value <= 0);
                let cls = 'ok';
                if (!isDone) cls = r.daysLeft <= 3 ? 'urgent' : (r.daysLeft <= 7 ? 'warning' : 'ok');
                const daysTxt = isDone ? (r.paid ? 'pago' : 'sem fatura') : (r.daysLeft < 0 ? `atrasada ${Math.abs(r.daysLeft)}d` : r.daysLeft === 0 ? 'vence hoje' : `em ${r.daysLeft}d`);
                const actionBtn = r.type === 'card'
                    ? `<button class="btn btn-ghost btn-sm" onclick="App.navigate('cards')"><i class="fas fa-credit-card"></i></button>`
                    : (r.paid
                        ? `<span class="badge badge-success">✓ Pago</span>`
                        : `<button class="btn btn-primary btn-sm" onclick="RecurringService.registerForCurrentMonth('${r.transaction.id}')"><i class="fas fa-check"></i> Pagar</button>`);

                return `<div class="bill-item ${cls}">
                    <div class="bill-icon"><i class="fas ${r.type === 'card' ? 'fa-credit-card' : 'fa-redo'}"></i></div>
                    <div class="bill-info">
                        <div class="bill-title">${sanitizeInput(r.title)} <span class="badge ${r.type === 'card' ? 'badge-info' : 'badge-warning'}">${r.type === 'card' ? 'Cartão' : 'Recorrente'}</span></div>
                        <div class="bill-meta">Vencimento ${formatDateBR(r.dueDate)} · ${daysTxt}</div>
                    </div>
                    <div class="bill-value ${r.value > 0 && !r.paid ? 'amount-negative' : 'text-muted'}">${formatCurrency(r.value)}</div>
                    <div>${actionBtn}</div>
                </div>`;
            };

            let html = pending.map(renderRow).join('');
            if (done.length > 0) {
                html += `<details class="mt-2"><summary style="cursor:pointer;font-size:var(--font-size-xs);color:var(--text-secondary);font-weight:600;">Concluídas neste mês (${done.length})</summary><div class="mt-2" style="opacity:0.85;">${done.map(renderRow).join('')}</div></details>`;
            }
            box.innerHTML = html;
        },

        renderRecentTransactions() {
            const box = document.getElementById('widgetRecentTransactions');
            const list = [...App.state.transactions].sort((a, b) => b.data.localeCompare(a.data)).slice(0, 5);
            if (list.length === 0) { box.innerHTML = '<div class="empty-state"><i class="fas fa-receipt"></i><p>Nenhuma anotação</p></div>'; return; }
            box.innerHTML = list.map(t => {
                const isTrf = t.tipo === 'transferencia';
                const metaConta = isTrf
                    ? `${sanitizeInput(t.contaOrigem || t.conta)} → ${sanitizeInput(t.contaDestino || '')}`
                    : `${sanitizeInput(t.categoria)} · ${sanitizeInput(t.conta)}`;
                const valHtml = isTrf
                    ? `<span class="font-mono text-accent" style="font-weight:700;"><i class="fas fa-right-left" style="font-size:0.75rem;margin-right:4px;"></i>${formatCurrency(t.valor)}</span>`
                    : `<span class="${t.tipo === 'entrada' ? 'amount-positive' : 'amount-negative'}">${formatSignedCurrency(t.valor, t.tipo === 'entrada' ? '+' : '-')}</span>`;
                return `
                <div class="flex-between" style="padding:9px 0;border-bottom:1px solid var(--border-light);">
                    <div>
                        <strong style="font-size:var(--font-size-sm);">${sanitizeInput(t.descricao)}</strong>
                        ${t.parcelas > 1 ? `<span class="installment-badge">${t.parcelaAtual}/${t.parcelas}</span>` : ''}
                        <br><small class="text-muted">${formatDateBR(t.data)} · ${metaConta}</small>
                    </div>
                    ${valHtml}
                </div>`;
            }).join('');
        },

        renderGoalsWidget() {
            const box = document.getElementById('widgetGoals');
            if (App.state.goals.length === 0) { box.innerHTML = '<div class="empty-state"><i class="fas fa-flag"></i><p>Nenhuma meta cadastrada</p></div>'; return; }
            box.innerHTML = App.state.goals.map(g => {
                const pct = Math.min(100, Math.round((g.valorAtual / g.valorAlvo) * 100));
                return `<div class="mb-3">
                    <div class="flex-between" style="font-size:var(--font-size-sm);"><strong>${sanitizeInput(g.nome)}</strong><span class="font-mono">${pct}%</span></div>
                    <div class="progress-bar-container"><div class="progress-bar-fill accent" style="width:${pct}%"></div></div>
                    <small class="text-muted">${formatCurrency(g.valorAtual)} / ${formatCurrency(g.valorAlvo)}</small>
                </div>`;
            }).join('');
        },

        renderPortfolioWidget() {
            const box = document.getElementById('widgetPortfolio');
            const positions = App.portfolio.getPositions();
            const ag = PositionEngine.calculateAggregates(positions);
            if (positions.length === 0) {
                box.innerHTML = `<div class="card-header"><span class="card-title"><i class="fas fa-chart-line" style="color:var(--accent);"></i> Carteira de Investimentos</span><button class="btn btn-ghost btn-sm" onclick="App.navigate('investments')">Abrir</button></div><div class="empty-state"><p>Nenhum investimento na carteira.</p></div>`;
                return;
            }
            const top = [...positions].sort((a, b) => b.marketValue - a.marketValue).slice(0, 6);
            box.innerHTML = `
                <div class="card-header">
                    <span class="card-title"><i class="fas fa-chart-line" style="color:var(--accent);"></i> Carteira de Investimentos</span>
                    <div style="display:flex;align-items:center;gap:10px;">
                        <span class="card-subtitle">${positions.length} ativos · ${formatCurrency(ag.totalMarket)}</span>
                        <button class="btn btn-ghost btn-sm" onclick="App.navigate('investments')">Ver completa</button>
                    </div>
                </div>
                <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(155px,1fr));gap:10px;">
                    ${top.map(p => {
                        const m = getAssetMeta(p.assetType);
                        return `<div style="padding:12px;border-radius:var(--radius-sm);background:var(--bg-input);border-left:3px solid ${m.color};">
                            <div style="font-weight:700;font-size:var(--font-size-sm);">${sanitizeInput(p.ticker)}</div>
                            <div class="font-mono" style="font-size:var(--font-size-sm);margin-top:2px;">${formatCurrency(p.marketValue)}</div>
                            <div class="${p.profit >= 0 ? 'amount-positive' : 'amount-negative'}" style="font-size:var(--font-size-xs);">${p.profitPercent >= 0 ? '+' : ''}${formatPercent(p.profitPercent)}</div>
                        </div>`;
                    }).join('')}
                </div>`;
        }
    },

    /* ============================================================
       GRÁFICOS (CHART.JS)
       ============================================================ */
    charts: {
        instances: {},
        destroy(key) { if (this.instances[key]) { this.instances[key].destroy(); delete this.instances[key]; } },
        _axisColors() {
            const dark = App.state.theme === 'dark';
            return { text: dark ? '#a0a5b5' : '#6b7280', grid: dark ? '#2d3143' : '#e5e7eb', legend: dark ? '#e8eaed' : '#1a1d23', border: dark ? '#1e2130' : '#ffffff' };
        },
        _tooltipConfig() {
            return {
                callbacks: {
                    label(ctx) {
                        const label = ctx.dataset?.label || ctx.label || '';
                        const val = typeof ctx.parsed === 'object' ? ctx.parsed.y : ctx.parsed;
                        const formatted = isPrivacyMode() ? 'R$ ***,**' : formatCurrencyPlain(val);
                        return label ? `${label}: ${formatted}` : formatted;
                    }
                }
            };
        },
        renderPizza(txs) {
            this.destroy('pizza');
            const byCat = {};
            txs.filter(t => t.tipo === 'saida').forEach(t => { byCat[t.categoria] = (byCat[t.categoria] || 0) + t.valor; });
            const labels = Object.keys(byCat);
            const canvas = toggleChartEmpty('chartPizza', labels.length === 0, 'Sem gastos no período');
            if (!canvas) return;
            const c = this._axisColors();
            const palette = ['#6c5ce7', '#00b894', '#fdcb6e', '#e17055', '#0984e3', '#a29bfe', '#55efc4', '#fab1a0'];
            this.instances.pizza = new Chart(canvas.getContext('2d'), {
                type: 'doughnut',
                data: { labels, datasets: [{ data: Object.values(byCat), backgroundColor: palette.slice(0, labels.length), borderColor: c.border, borderWidth: 3 }] },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { color: c.legend, font: { size: 11 } } }, tooltip: this._tooltipConfig() } }
            });
        },
        renderBarras(txs) {
            this.destroy('barras');
            const e = App.metrics.totalEntradas(txs), s = App.metrics.totalSaidas(txs);
            const canvas = toggleChartEmpty('chartBarras', e === 0 && s === 0, 'Sem movimentações no período');
            if (!canvas) return;
            const c = this._axisColors();
            this.instances.barras = new Chart(canvas.getContext('2d'), {
                type: 'bar',
                data: { labels: ['Receitas', 'Despesas'], datasets: [{ data: [e, s], backgroundColor: ['#00b894', '#e17055'], borderRadius: 8 }] },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: this._tooltipConfig() }, scales: { y: { beginAtZero: true, ticks: { color: c.text, callback: v => formatCurrencyCompact(v) }, grid: { color: c.grid } }, x: { ticks: { color: c.text }, grid: { display: false } } } }
            });
        },
        renderLinha() {
            this.destroy('linha');
            const md = {}, now = new Date();
            for (let i = 11; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); md[`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`] = { e: 0, s: 0 }; }
            App.state.transactions.forEach(t => { if (isInvoicePaymentTx(t)) return; const k = t.data.substring(0, 7); if (md[k]) { if (t.tipo === 'entrada') md[k].e += t.valor; else if (t.tipo === 'saida') md[k].s += t.valor; } });
            const labels = Object.keys(md).map(k => { const [y, m] = k.split('-'); return `${getMonthShort(parseInt(m) - 1)}/${y.substring(2)}`; });
            let cum = 0;
            const data = Object.values(md).map(v => { cum += (v.e - v.s); return cum; });
            const canvas = document.getElementById('chartLinha');
            if (!canvas) return;
            const c = this._axisColors();
            this.instances.linha = new Chart(canvas.getContext('2d'), {
                type: 'line',
                data: { labels, datasets: [{ label: 'Saldo Acumulado', data, borderColor: '#6c5ce7', backgroundColor: 'rgba(108,92,231,0.12)', fill: true, tension: 0.35, pointRadius: 3 }] },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: c.legend } }, tooltip: this._tooltipConfig() }, scales: { y: { ticks: { color: c.text, callback: v => formatCurrencyCompact(v) }, grid: { color: c.grid } }, x: { ticks: { color: c.text }, grid: { display: false } } } }
            });
        },
        renderCardUsage() {
            this.destroy('cardUsage');
            const cards = App.state.cards || [];
            const canvas = toggleChartEmpty('chartCardUsage', cards.length === 0, 'Nenhum cartão cadastrado');
            if (!canvas) return;
            const c = this._axisColors();
            const usados = cards.map(card => getCardUsedLimit(card));
            const disp = cards.map((card, i) => Math.max(0, (card.limite || 0) - usados[i]));
            this.instances.cardUsage = new Chart(canvas.getContext('2d'), {
                type: 'bar',
                data: {
                    labels: cards.map(x => x.nome),
                    datasets: [
                        { label: 'Em aberto', data: usados, backgroundColor: '#e17055', borderRadius: 6, stack: 's' },
                        { label: 'Disponível', data: disp, backgroundColor: '#00b894', borderRadius: 6, stack: 's' }
                    ]
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: c.legend, font: { size: 11 } } }, tooltip: this._tooltipConfig() }, scales: { y: { stacked: true, beginAtZero: true, ticks: { color: c.text, callback: v => formatCurrencyCompact(v) }, grid: { color: c.grid } }, x: { stacked: true, ticks: { color: c.text }, grid: { display: false } } } }
            });
        },
        renderMonthlySpending() {
            this.destroy('monthlySpending');
            const months = [], now = new Date();
            for (let i = 5; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); }
            const canvas = toggleChartEmpty('chartMonthlySpending', false);
            if (!canvas) return;
            const c = this._axisColors();
            this.instances.monthlySpending = new Chart(canvas.getContext('2d'), {
                type: 'bar',
                data: {
                    labels: months.map(m => { const [y, mo] = m.split('-'); return `${getMonthShort(parseInt(mo) - 1)}/${y.substring(2)}`; }),
                    datasets: [
                        { label: 'Receitas', data: months.map(m => App.state.transactions.filter(t => !isInvoicePaymentTx(t) && t.tipo === 'entrada' && t.data.startsWith(m)).reduce((s, t) => s + t.valor, 0)), backgroundColor: '#00b894', borderRadius: 6 },
                        { label: 'Despesas', data: months.map(m => App.state.transactions.filter(t => !isInvoicePaymentTx(t) && t.tipo === 'saida' && t.data.startsWith(m)).reduce((s, t) => s + t.valor, 0)), backgroundColor: '#e17055', borderRadius: 6 }
                    ]
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: c.legend, font: { size: 11 } } }, tooltip: this._tooltipConfig() }, scales: { y: { beginAtZero: true, ticks: { color: c.text, callback: v => formatCurrencyCompact(v) }, grid: { color: c.grid } }, x: { ticks: { color: c.text }, grid: { display: false } } } }
            });
        },
        renderCardEvolution() {
            this.destroy('cardEvolution');
            const cards = App.state.cards || [];
            const canvas = toggleChartEmpty('chartCardEvolution', cards.length === 0, 'Nenhum cartão cadastrado');
            if (!canvas) return;
            const months = [], now = new Date();
            for (let i = 11; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); }
            const c = this._axisColors();
            const palette = ['#6c5ce7', '#00b894', '#e17055', '#fdcb6e', '#0984e3'];
            this.instances.cardEvolution = new Chart(canvas.getContext('2d'), {
                type: 'line',
                data: {
                    labels: months.map(m => { const [y, mo] = m.split('-'); return `${getMonthShort(parseInt(mo) - 1)}/${y.substring(2)}`; }),
                    datasets: cards.map((card, i) => ({
                        label: card.nome,
                        data: months.map(m => App.state.transactions.filter(t => !isInvoicePaymentTx(t) && t.tipo === 'saida' && t.cardId === card.id && getInvoiceMonth(t.data, card) === m).reduce((s, t) => s + t.valor, 0)),
                        borderColor: card.cor || palette[i % palette.length],
                        borderWidth: 2.5, tension: 0.3, fill: false
                    }))
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: c.legend, font: { size: 11 } } }, tooltip: this._tooltipConfig() }, scales: { y: { beginAtZero: true, ticks: { color: c.text, callback: v => formatCurrencyCompact(v) }, grid: { color: c.grid } }, x: { ticks: { color: c.text }, grid: { display: false } } } }
            });
        },
        renderDividendsMonthly() {
            this.destroy('dividendsMonthly');
            const months = [], now = new Date();
            for (let i = 5; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); }
            const vals = months.map(m => (App.state.dividends || []).filter(d => d.date && d.date.startsWith(m)).reduce((s, d) => s + d.value, 0));
            const canvas = toggleChartEmpty('chartDividendsMonthly', vals.every(v => v === 0), 'Sem proventos nos últimos 6 meses');
            if (!canvas) return;
            const c = this._axisColors();
            this.instances.dividendsMonthly = new Chart(canvas.getContext('2d'), {
                type: 'bar',
                data: {
                    labels: months.map(m => { const [y, mo] = m.split('-'); return `${getMonthShort(parseInt(mo) - 1)}/${y.substring(2)}`; }),
                    datasets: [{ label: 'Proventos (R$)', data: vals, backgroundColor: '#00b894', borderRadius: 7 }]
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: this._tooltipConfig() }, scales: { y: { beginAtZero: true, ticks: { color: c.text, callback: v => formatCurrencyCompact(v) }, grid: { color: c.grid } }, x: { ticks: { color: c.text }, grid: { display: false } } } }
            });
        }
    },

    /* ============================================================
       ANOTAÇÕES (RÁPIDAS + DETALHADAS + TRANSFERÊNCIAS + PARCELAS)
       ============================================================ */
    transactions: {
        sortField: 'data',
        sortDirection: 'desc',
        _quickType: 'saida',
        _modalTipo: 'saida',
        _editingInstallment: false,

        _getCategories(tipo) {
            const cats = App.state.categories || DEFAULT_CATEGORIES;
            return (cats[tipo] && cats[tipo].length) ? cats[tipo] : (DEFAULT_CATEGORIES[tipo] || DEFAULT_CATEGORIES.saida);
        },

        _quickCatManuallyChanged: false,
        _modalCatManuallyChanged: false,
        _modalAccManuallyChanged: false,

        _normalizeText(str) {
            return String(str || '')
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .trim();
        },

        getDefaultAccountValue(tipo = 'saida') {
            const accounts = AccountService.getAccounts();
            const cards = App.state.cards || [];
            const qes = App.state.quickEntrySettings || {};
            const pref = tipo === 'entrada' ? qes.defaultIncomeAccount : qes.defaultExpenseAccount;
            if (pref) {
                if (pref.startsWith('acc:') && accounts.includes(pref.substring(4))) return pref;
                if (tipo === 'saida' && pref.startsWith('card:') && cards.some(c => c.id === pref.substring(5))) return pref;
            }
            return `acc:${accounts[0]}`;
        },

        getTopCategories(tipo = 'saida', limit = 5) {
            const cats = this._getCategories(tipo);
            const counts = {};
            (App.state.transactions || []).forEach(t => {
                if (t.tipo === tipo && t.categoria && cats.includes(t.categoria)) {
                    counts[t.categoria] = (counts[t.categoria] || 0) + 1;
                }
            });
            return [...cats].sort((a, b) => (counts[b] || 0) - (counts[a] || 0)).slice(0, limit);
        },

        suggestCategoryByTitle(title, tipo = 'saida') {
            const qes = App.state.quickEntrySettings || {};
            if (qes.autoSuggestCategory === false) return null;
            const norm = this._normalizeText(title);
            if (norm.length < 2) return null;
            const cats = this._getCategories(tipo);
            if (!cats.length) return null;

            const scoreByCat = {};
            const txs = App.state.transactions || [];
            for (let i = txs.length - 1; i >= 0; i--) {
                const t = txs[i];
                if (t.tipo !== tipo || !t.categoria || !cats.includes(t.categoria)) continue;
                const dNorm = this._normalizeText(t.descricao);
                if (!dNorm || dNorm.length < 2) continue;
                let pts = 0;
                if (dNorm === norm) pts = 10;
                else if (dNorm.startsWith(norm) || norm.startsWith(dNorm)) pts = 6;
                else if (norm.length >= 3 && (dNorm.includes(norm) || norm.includes(dNorm))) pts = 3;
                if (pts > 0) scoreByCat[t.categoria] = (scoreByCat[t.categoria] || 0) + pts;
            }
            const bestHist = Object.entries(scoreByCat).sort((a, b) => b[1] - a[1])[0];
            if (bestHist && bestHist[1] >= 3) {
                return { category: bestHist[0], source: 'historico' };
            }

            const keywordMap = tipo === 'entrada' ? {
                'Salário': ['salario', 'holerite', 'pagamento', 'folha', '13o', 'ferias', 'prolabore'],
                'Investimentos': ['dividendo', 'provento', 'jcp', 'rendimento', 'cdb', 'fii', 'tesouro', 'resgate'],
                'Freelance': ['freela', 'freelance', 'projeto', 'consultoria', 'aula', 'servico'],
                'Reembolso': ['reembolso', 'estorno', 'cashback', 'devolucao'],
                'Venda': ['venda', 'olx', 'mercado livre', 'enjoei', 'desapego'],
                'Bolsa': ['bolsa', 'fapesp', 'cnpq', 'capes', 'auxilio'],
                'Renda Extra': ['extra', 'pix', 'comissao', 'bonus', 'premio']
            } : {
                'Alimentação': ['mercado', 'supermercado', 'atacadao', 'assai', 'carrefour', 'padaria', 'acougue', 'hortifruti', 'ifood', 'rappi', 'restaurante', 'lanche', 'pizza', 'burger', 'cafe', 'almoco', 'jantar', 'marmita', 'sorvete', 'acai', 'bebida'],
                'Transporte': ['uber', '99', 'taxi', 'gasolina', 'etanol', 'combustivel', 'posto', 'shell', 'ipiranga', 'estacionamento', 'pedagio', 'onibus', 'metro', 'passagem', 'oficina', 'mecanico', 'pneu'],
                'Moradia': ['aluguel', 'condominio', 'energia', 'luz', 'cpfl', 'enel', 'agua', 'sabesp', 'gas', 'internet', 'vivo', 'claro', 'tim', 'iptu', 'reforma', 'moveis'],
                'Saúde': ['farmacia', 'drogaria', 'drogasil', 'raia', 'pague menos', 'remedio', 'medico', 'consulta', 'dentista', 'exame', 'laboratorio', 'hospital', 'plano de saude', 'unimed', 'academia', 'psicologo'],
                'Assinaturas': ['netflix', 'spotify', 'youtube', 'prime', 'amazon prime', 'disney', 'max', 'hbo', 'globoplay', 'icloud', 'google one', 'chatgpt', 'gemini', 'assinatura', 'mensalidade'],
                'Lazer': ['cinema', 'ingresso', 'show', 'bar', 'viagem', 'hotel', 'airbnb', 'passeio', 'jogo', 'steam', 'playstation', 'xbox', 'futebol', 'festa'],
                'Compras': ['amazon', 'mercado livre', 'shopee', 'shein', 'magalu', 'americanas', 'roupa', 'tenis', 'calcado', 'shopping', 'presente', 'eletronico', 'celular'],
                'Educação': ['curso', 'livro', 'faculdade', 'escola', 'udemy', 'alura', 'papelaria', 'material', 'ingles'],
                'Serviços': ['barbearia', 'cabeleireiro', 'salao', 'manicure', 'lavanderia', 'correios', 'frete', 'cartorio', 'conserto', 'manutencao'],
                'Impostos': ['imposto', 'ipva', 'irpf', 'taxa', 'darf', 'multa', 'detran', 'anuidade', 'tarifa']
            };

            for (const [catName, words] of Object.entries(keywordMap)) {
                const targetCat = cats.find(c => this._normalizeText(c) === this._normalizeText(catName));
                if (!targetCat) continue;
                if (words.some(w => norm.includes(w))) {
                    return { category: targetCat, source: 'sugestao' };
                }
            }
            return null;
        },

        _buildAccountOnlyOptionsHTML(selectedVal = '') {
            const accounts = AccountService.getAccounts();
            const chosen = accounts.includes(selectedVal) ? selectedVal : accounts[0];
            return accounts.map(a => {
                const bal = AccountService.getAccountBalance(a);
                return `<option value="acc:${escapeAttr(a)}" ${chosen === a ? 'selected' : ''}>${sanitizeInput(a)} (${formatCurrencyPlain(bal, true)})</option>`;
            }).join('');
        },

        _buildAccountOptionsHTML(selectedVal = '', tipo = 'saida') {
            const accounts = AccountService.getAccounts();
            const cards = App.state.cards || [];
            const defaultVal = this.getDefaultAccountValue(tipo || 'saida');
            const chosen = selectedVal || defaultVal;
            const accOpts = accounts.map(a => {
                const val = `acc:${a}`;
                const star = val === defaultVal ? '★ ' : '';
                return `<option value="${escapeAttr(val)}" ${chosen === val ? 'selected' : ''}>${star}${sanitizeInput(a)}</option>`;
            }).join('');
            const cardOpts = cards.map(c => {
                const val = `card:${c.id}`;
                const star = val === defaultVal ? '★ ' : '';
                return `<option value="${escapeAttr(val)}" ${chosen === val ? 'selected' : ''}>${star}💳 ${sanitizeInput(c.nome)}</option>`;
            }).join('');
            const accGroup = `<optgroup label="Contas">${accOpts}</optgroup>`;
            const cardGroup = cardOpts ? `<optgroup label="Cartões de Crédito">${cardOpts}</optgroup>` : '';
            return (defaultVal.startsWith('card:') && cardGroup) ? (cardGroup + accGroup) : (accGroup + cardGroup);
        },

        initQuickBar() {
            const dEl = document.getElementById('quickData');
            if (dEl && !dEl.value) dEl.value = getTodayISO();
            this._quickCatManuallyChanged = false;
            this._syncQuickBarFields(true);
        },

        _syncQuickBarFields(useDefaultAccount = false) {
            const isTrf = this._quickType === 'transferencia';
            const catField = document.getElementById('quickCategoriaField');
            const contaLbl = document.getElementById('quickContaLabel');
            const contaSel = document.getElementById('quickConta');
            const destField = document.getElementById('quickContaDestinoField');
            const destSel = document.getElementById('quickContaDestino');
            const chipsLabel = document.getElementById('quickChipsLabel');
            const chipsBox = document.getElementById('quickCategoryChips');
            const hintEl = document.getElementById('quickAutoCatHint');

            if (catField) catField.style.display = isTrf ? 'none' : '';
            if (destField) destField.style.display = isTrf ? '' : 'none';
            if (contaLbl) contaLbl.textContent = isTrf ? 'Conta de Origem' : 'Conta / Cartão';
            if (chipsLabel) chipsLabel.style.display = isTrf ? 'none' : '';
            if (chipsBox) chipsBox.style.display = isTrf ? 'none' : '';
            if (hintEl && isTrf) hintEl.style.display = 'none';

            const accounts = AccountService.getAccounts();
            if (contaSel) {
                const defAcc = this.getDefaultAccountValue(this._quickType);
                const prev = useDefaultAccount ? defAcc : (contaSel.value || defAcc);
                if (isTrf) {
                    const prevAcc = prev.startsWith('acc:') ? prev.substring(4) : accounts[0];
                    contaSel.innerHTML = this._buildAccountOnlyOptionsHTML(prevAcc);
                } else {
                    contaSel.innerHTML = this._buildAccountOptionsHTML(prev, this._quickType);
                }
            }
            if (destSel && isTrf) {
                const origemAcc = (contaSel?.value || '').replace(/^acc:/, '');
                const prevDest = (destSel.value || '').replace(/^acc:/, '');
                const fallbackDest = accounts.find(a => a !== origemAcc) || accounts[0];
                const chosenDest = (prevDest && prevDest !== origemAcc && accounts.includes(prevDest)) ? prevDest : fallbackDest;
                destSel.innerHTML = this._buildAccountOnlyOptionsHTML(chosenDest);
            }
            if (!isTrf) this.renderQuickCategories();
        },

        setQuickType(tipo) {
            this._quickType = tipo;
            this._quickCatManuallyChanged = false;
            document.querySelectorAll('#quickTypeToggle .seg-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-type') === tipo));
            this._syncQuickBarFields(true);
            const descVal = document.getElementById('quickDescricao')?.value || '';
            if (descVal && tipo !== 'transferencia') this.onQuickDescriptionInput(descVal);
            document.getElementById('quickValor')?.focus();
        },

        renderQuickCategories() {
            const cats = this._getCategories(this._quickType);
            const topCats = this.getTopCategories(this._quickType, 6);
            const sel = document.getElementById('quickCategoria');
            const chips = document.getElementById('quickCategoryChips');
            if (sel) {
                const cur = cats.includes(sel.value) ? sel.value : cats[0];
                sel.innerHTML = cats.map(c => `<option value="${escapeAttr(c)}" ${c === cur ? 'selected' : ''}>${sanitizeInput(c)}</option>`).join('');
            }
            if (chips) {
                const activeCat = sel?.value || cats[0];
                chips.innerHTML = topCats.map(c =>
                    `<button type="button" class="chip-btn ${c === activeCat ? 'active' : ''}" onclick="App.transactions.pickQuickCategory('${escapeAttr(c)}')">${sanitizeInput(c)}</button>`
                ).join('');
            }
        },

        pickQuickCategory(cat) {
            this._quickCatManuallyChanged = true;
            const sel = document.getElementById('quickCategoria');
            if (sel) sel.value = cat;
            const hintEl = document.getElementById('quickAutoCatHint');
            if (hintEl) hintEl.style.display = 'none';
            this.renderQuickCategories();
            const vEl = document.getElementById('quickValor');
            const descEl = document.getElementById('quickDescricao');
            if (vEl && !vEl.value) vEl.focus();
            else if (descEl) descEl.focus();
        },

        onQuickCategoryManualChange() {
            this._quickCatManuallyChanged = true;
            const hintEl = document.getElementById('quickAutoCatHint');
            if (hintEl) hintEl.style.display = 'none';
            this.renderQuickCategories();
        },

        onQuickDescriptionInput(val) {
            if (this._quickType === 'transferencia' || this._quickCatManuallyChanged) return;
            const hintEl = document.getElementById('quickAutoCatHint');
            const suggestion = this.suggestCategoryByTitle(val, this._quickType);
            if (!suggestion) {
                if (hintEl) hintEl.style.display = 'none';
                return;
            }
            const sel = document.getElementById('quickCategoria');
            if (sel && sel.value !== suggestion.category) {
                sel.value = suggestion.category;
                this.renderQuickCategories();
            }
            if (hintEl) {
                hintEl.textContent = suggestion.source === 'historico' ? '✨ Histórico' : '✨ Auto';
                hintEl.style.display = 'inline-flex';
            }
        },

        saveQuick(e) {
            if (e) e.preventDefault();
            const vEl = document.getElementById('quickValor');
            const descEl = document.getElementById('quickDescricao');
            const catEl = document.getElementById('quickCategoria');
            const contaEl = document.getElementById('quickConta');
            const destEl = document.getElementById('quickContaDestino');
            const dataEl = document.getElementById('quickData');

            const valor = parseFloat(vEl?.value);
            if (!valor || valor <= 0) { App.ui.toast('Informe o valor.', 'error'); return; }

            const data = dataEl?.value || getTodayISO();

            if (this._quickType === 'transferencia') {
                const contaOrigem = (contaEl?.value || '').replace(/^acc:/, '') || AccountService.getAccounts()[0];
                const contaDestino = (destEl?.value || '').replace(/^acc:/, '');
                if (!contaDestino || contaOrigem === contaDestino) {
                    App.ui.toast('Escolha contas diferentes para origem e destino.', 'error');
                    return;
                }
                const descricao = sanitizeInput(descEl?.value) || `Transferência ${contaOrigem} → ${contaDestino}`;
                App.state.transactions.push({
                    id: generateId(), data, valor, tipo: 'transferencia',
                    categoria: 'Transferência', conta: contaOrigem,
                    contaOrigem, contaDestino, cardId: null, descricao,
                    recorrente: false, parcelas: 1, parcelaAtual: 1
                });
                App.saveData();
                App.ui.toast(`Transferência de ${formatCurrencyPlain(valor, true)} (${contaOrigem} → ${contaDestino}) salva!`, 'success', 2400);
                vEl.value = '';
                descEl.value = '';
                this._quickCatManuallyChanged = false;
                this.refresh();
                vEl.focus();
                return;
            }

            const cats = this._getCategories(this._quickType);
            const categoria = catEl?.value || cats[0];
            const descricao = sanitizeInput(descEl?.value) || categoria;
            const contaRaw = contaEl?.value || this.getDefaultAccountValue(this._quickType);

            let conta = AccountService.getAccounts()[0], cardId = null;
            if (contaRaw.startsWith('card:')) {
                cardId = contaRaw.substring(5);
                const card = App.state.cards.find(c => c.id === cardId);
                conta = card ? `Cartão ${card.nome}` : 'Cartão';
            } else if (contaRaw.startsWith('acc:')) {
                conta = contaRaw.substring(4);
            }

            App.state.transactions.push({
                id: generateId(), data, valor, tipo: this._quickType,
                categoria, conta, cardId, descricao,
                recorrente: false, parcelas: 1, parcelaAtual: 1
            });
            App.saveData();
            App.ui.toast(`${isPrivacyMode() ? '' : (this._quickType === 'entrada' ? '+' : '-')}${formatCurrencyPlain(valor, true)} (${descricao}) anotado!`, 'success', 2200);
            vEl.value = '';
            descEl.value = '';
            this._quickCatManuallyChanged = false;
            const hintEl = document.getElementById('quickAutoCatHint');
            if (hintEl) hintEl.style.display = 'none';
            this.refresh();
            vEl.focus();
        },

        openTransferModal() {
            const accounts = AccountService.getAccounts();
            this.openModal({
                id: '',
                data: getTodayISO(),
                valor: '',
                tipo: 'transferencia',
                categoria: 'Transferência',
                conta: accounts[0],
                contaOrigem: accounts[0],
                contaDestino: accounts[1] || accounts[0],
                cardId: null,
                descricao: '',
                recorrente: false,
                parcelas: 1,
                parcelaAtual: 1
            }, true);
        },

        openModalFromQuick() {
            const contaRaw = document.getElementById('quickConta')?.value || `acc:${AccountService.getAccounts()[0]}`;
            const destRaw = document.getElementById('quickContaDestino')?.value || '';
            let conta = AccountService.getAccounts()[0], cardId = null;
            if (contaRaw.startsWith('card:')) {
                cardId = contaRaw.substring(5);
                const card = App.state.cards.find(c => c.id === cardId);
                conta = card ? `Cartão ${card.nome}` : 'Cartão';
            } else if (contaRaw.startsWith('acc:')) {
                conta = contaRaw.substring(4);
            }
            this.openModal({
                id: '',
                data: document.getElementById('quickData')?.value || getTodayISO(),
                valor: document.getElementById('quickValor')?.value || '',
                tipo: this._quickType,
                categoria: document.getElementById('quickCategoria')?.value || '',
                conta,
                contaOrigem: conta,
                contaDestino: destRaw.replace(/^acc:/, '') || AccountService.getAccounts()[1] || conta,
                cardId,
                descricao: document.getElementById('quickDescricao')?.value || '',
                recorrente: false, parcelas: 1, parcelaAtual: 1
            }, true);
        },

        openModal(tx = null, isPreset = false) {
            const isEdit = tx !== null && !isPreset && !!tx.id;
            const accounts = AccountService.getAccounts();
            const d = tx || {
                id: '', data: getTodayISO(), valor: '', tipo: 'saida', categoria: '',
                conta: accounts[0], contaOrigem: accounts[0], contaDestino: accounts[1] || accounts[0],
                cardId: null, descricao: '', recorrente: false, parcelas: 1, parcelaAtual: 1
            };
            this._modalTipo = d.tipo || 'saida';
            this._editingInstallment = isEdit && !!(d.installmentGroupId || (d.parcelas && d.parcelas > 1));
            this._modalCatManuallyChanged = isEdit || (isPreset && !!d.categoria);
            this._modalAccManuallyChanged = isEdit || isPreset;
            const isTrf = this._modalTipo === 'transferencia';
            const selAcc = (isEdit || isPreset)
                ? (d.cardId ? `card:${d.cardId}` : `acc:${d.conta || accounts[0]}`)
                : this.getDefaultAccountValue(this._modalTipo);
            const isDefaultCard = selAcc.startsWith('card:') && this._modalTipo === 'saida';
            const origemVal = d.contaOrigem || d.conta || accounts[0];
            const destinoVal = d.contaDestino || accounts.find(a => a !== origemVal) || accounts[0];

            const installmentScopeHtml = this._editingInstallment ? `
                <div class="installment-scope-box" id="installmentEditScopeBox">
                    <div class="form-label" style="margin-bottom:8px;">
                        <i class="fas fa-layer-group" style="color:var(--accent);"></i>
                        Compra parcelada (${d.parcelaAtual || 1}/${d.parcelas || 1}) · O que deseja atualizar?
                    </div>
                    <label class="installment-scope-option">
                        <input type="radio" name="txEditScope" value="single" checked>
                        <span><strong>Apenas esta parcela</strong> (${d.parcelaAtual || 1}/${d.parcelas || 1})</span>
                    </label>
                    <label class="installment-scope-option">
                        <input type="radio" name="txEditScope" value="future">
                        <span><strong>Esta e as próximas parcelas</strong> (${d.parcelaAtual || 1}/${d.parcelas || 1} até ${d.parcelas || 1}/${d.parcelas || 1})</span>
                    </label>
                </div>` : '';

            const body = `
                <div class="form-group">
                    <div class="segmented-toggle full-width cols-3" id="txModalTypeToggle">
                        <button type="button" class="seg-btn seg-danger ${this._modalTipo === 'saida' ? 'active' : ''}" data-type="saida" onclick="App.transactions.setModalTipo('saida')"><i class="fas fa-arrow-up"></i> Gasto</button>
                        <button type="button" class="seg-btn seg-success ${this._modalTipo === 'entrada' ? 'active' : ''}" data-type="entrada" onclick="App.transactions.setModalTipo('entrada')"><i class="fas fa-arrow-down"></i> Receita</button>
                        <button type="button" class="seg-btn seg-info ${this._modalTipo === 'transferencia' ? 'active' : ''}" data-type="transferencia" onclick="App.transactions.setModalTipo('transferencia')"><i class="fas fa-right-left"></i> Transferência</button>
                    </div>
                </div>
                ${installmentScopeHtml}
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Valor (R$) *</label>
                        <input type="number" step="0.01" min="0.01" class="form-input quick-input-money" id="txValor" inputmode="decimal" value="${d.valor}" oninput="App.transactions.updateInstallmentPreview()">
                    </div>
                    <div class="form-group">
                        <label class="form-label">Data *</label>
                        <input type="date" class="form-input" id="txData" value="${d.data}">
                        <div class="quick-date-row">
                            <button type="button" class="mini-pill" onclick="setInputDateQuick('txData',0)">Hoje</button>
                            <button type="button" class="mini-pill" onclick="setInputDateQuick('txData',-1)">Ontem</button>
                        </div>
                    </div>
                </div>
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Descrição</label>
                        <input type="text" class="form-input" id="txDescricao" value="${escapeAttr(d.descricao)}" placeholder="Ex: Supermercado, Uber, Salário..." oninput="App.transactions.onModalDescriptionInput(this.value)">
                    </div>
                    <div class="form-group" id="txCategoriaGroup" style="${isTrf ? 'display:none;' : ''}">
                        <label class="form-label">Categoria * <span class="auto-cat-badge" id="modalAutoCatHint" style="display:none;"></span></label>
                        <select class="form-select" id="txCategoria" onchange="App.transactions.onModalCategoryManualChange()"></select>
                    </div>
                </div>
                <div class="form-group" id="txModalCategoryChipsGroup" style="${isTrf ? 'display:none;' : ''};margin-top:-8px;">
                    <div class="modal-cat-chips" id="txModalCategoryChips"></div>
                </div>
                <div class="form-group" id="txStandardAccountGroup" style="${isTrf ? 'display:none;' : ''}">
                    <label class="form-label">Conta / Cartão *</label>
                    <select class="form-select" id="txConta" onchange="App.transactions.onAccountChange(true)">${this._buildAccountOptionsHTML(selAcc, this._modalTipo)}</select>
                </div>
                <div class="form-row" id="txTransferAccountsGroup" style="${isTrf ? '' : 'display:none;'}">
                    <div class="form-group">
                        <label class="form-label">Conta de Origem *</label>
                        <select class="form-select" id="txContaOrigem">${this._buildAccountOnlyOptionsHTML(origemVal)}</select>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Conta de Destino *</label>
                        <select class="form-select" id="txContaDestino">${this._buildAccountOnlyOptionsHTML(destinoVal)}</select>
                    </div>
                </div>
                <div class="form-row" id="installmentRow" style="${(!isTrf && !this._editingInstallment && isDefaultCard) ? '' : 'display:none;'}">
                    <div class="form-group">
                        <label class="form-label">Parcelas</label>
                        <input type="number" min="1" max="48" class="form-input" id="txParcelas" value="${d.parcelas || 1}" oninput="App.transactions.updateInstallmentPreview()">
                    </div>
                    <div class="form-group">
                        <label class="form-label">Prévia</label>
                        <div id="installmentPreview" style="padding:10px;background:var(--bg-input);border-radius:var(--radius-sm);font-size:var(--font-size-xs);">${this._installmentText(d.valor, d.parcelas || 1)}</div>
                    </div>
                </div>
                <div class="form-group" id="txRecorrenteGroup" style="${(isTrf || this._editingInstallment) ? 'display:none;' : ''}">
                    <label class="form-label"><input type="checkbox" id="txRecorrente" ${d.recorrente ? 'checked' : ''}> Conta recorrente todo mês (aparece em Lembretes)</label>
                </div>
                <input type="hidden" id="txId" value="${isEdit ? d.id : ''}">`;

            const footer = `<button class="btn btn-ghost" onclick="App.ui.closeModal()">Cancelar</button>${isEdit ? `<button class="btn btn-danger" onclick="App.transactions.delete('${d.id}')">Excluir</button>` : `<button class="btn btn-secondary" id="btnSaveTxAddMore"><i class="fas fa-plus"></i> Salvar e +1</button>`}<button class="btn btn-primary" id="btnSaveTx">Salvar</button>`;
            App.ui.openModal(isEdit ? 'Editar Anotação' : (isTrf ? 'Nova Transferência' : 'Nova Anotação'), body, footer);
            if (!isTrf) this.updateCategorias(d.categoria);
            document.getElementById('btnSaveTx').onclick = () => this.save(isEdit, false);
            const addMoreBtn = document.getElementById('btnSaveTxAddMore');
            if (addMoreBtn) addMoreBtn.onclick = () => this.save(false, true);
        },

        setModalTipo(tipo) {
            this._modalTipo = tipo;
            this._modalCatManuallyChanged = false;
            document.querySelectorAll('#txModalTypeToggle .seg-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-type') === tipo));
            const isTrf = tipo === 'transferencia';
            const catGrp = document.getElementById('txCategoriaGroup');
            const chipsGrp = document.getElementById('txModalCategoryChipsGroup');
            const stdAcc = document.getElementById('txStandardAccountGroup');
            const trfAcc = document.getElementById('txTransferAccountsGroup');
            const instRow = document.getElementById('installmentRow');
            const recGrp = document.getElementById('txRecorrenteGroup');
            const hintEl = document.getElementById('modalAutoCatHint');

            if (catGrp) catGrp.style.display = isTrf ? 'none' : '';
            if (chipsGrp) chipsGrp.style.display = isTrf ? 'none' : '';
            if (stdAcc) stdAcc.style.display = isTrf ? 'none' : '';
            if (trfAcc) trfAcc.style.display = isTrf ? '' : 'none';
            if (recGrp) recGrp.style.display = (isTrf || this._editingInstallment) ? 'none' : '';
            if (hintEl) hintEl.style.display = 'none';

            if (!isTrf) {
                if (!this._modalAccManuallyChanged) {
                    const contaSel = document.getElementById('txConta');
                    if (contaSel) contaSel.innerHTML = this._buildAccountOptionsHTML(this.getDefaultAccountValue(tipo), tipo);
                }
                this.updateCategorias();
                const descVal = document.getElementById('txDescricao')?.value || '';
                if (descVal) this.onModalDescriptionInput(descVal);
                this.onAccountChange(false);
            } else if (instRow) {
                instRow.style.display = 'none';
            }
        },

        updateCategorias(selected = '') {
            const sel = document.getElementById('txCategoria');
            if (!sel) return;
            const cats = this._getCategories(this._modalTipo);
            const active = (selected && cats.includes(selected)) ? selected : cats[0];
            sel.innerHTML = cats.map(c => `<option value="${escapeAttr(c)}" ${c === active ? 'selected' : ''}>${sanitizeInput(c)}</option>`).join('');
            this.renderModalCategoryChips();
        },

        renderModalCategoryChips() {
            const box = document.getElementById('txModalCategoryChips');
            if (!box || this._modalTipo === 'transferencia') return;
            const activeCat = document.getElementById('txCategoria')?.value || '';
            const topCats = this.getTopCategories(this._modalTipo, 5);
            box.innerHTML = topCats.map(c =>
                `<button type="button" class="chip-btn ${c === activeCat ? 'active' : ''}" onclick="App.transactions.pickModalCategory('${escapeAttr(c)}')">${sanitizeInput(c)}</button>`
            ).join('');
        },

        pickModalCategory(cat) {
            this._modalCatManuallyChanged = true;
            const sel = document.getElementById('txCategoria');
            if (sel) sel.value = cat;
            const hintEl = document.getElementById('modalAutoCatHint');
            if (hintEl) hintEl.style.display = 'none';
            this.renderModalCategoryChips();
        },

        onModalCategoryManualChange() {
            this._modalCatManuallyChanged = true;
            const hintEl = document.getElementById('modalAutoCatHint');
            if (hintEl) hintEl.style.display = 'none';
            this.renderModalCategoryChips();
        },

        onModalDescriptionInput(val) {
            if (this._modalTipo === 'transferencia' || this._modalCatManuallyChanged) return;
            const hintEl = document.getElementById('modalAutoCatHint');
            const suggestion = this.suggestCategoryByTitle(val, this._modalTipo);
            if (!suggestion) {
                if (hintEl) hintEl.style.display = 'none';
                return;
            }
            const sel = document.getElementById('txCategoria');
            if (sel && sel.value !== suggestion.category) {
                sel.value = suggestion.category;
                this.renderModalCategoryChips();
            }
            if (hintEl) {
                hintEl.textContent = suggestion.source === 'historico' ? '✨ Do seu histórico' : '✨ Sugerido';
                hintEl.style.display = 'inline-flex';
            }
        },

        onAccountChange(isManual = false) {
            if (isManual) this._modalAccManuallyChanged = true;
            if (this._modalTipo === 'transferencia' || this._editingInstallment) {
                const r = document.getElementById('installmentRow');
                if (r) r.style.display = 'none';
                return;
            }
            const isCard = document.getElementById('txConta')?.value.startsWith('card:') && this._modalTipo === 'saida';
            const r = document.getElementById('installmentRow');
            if (r) r.style.display = isCard ? '' : 'none';
            this.updateInstallmentPreview();
        },

        _installmentText(val, parc) {
            const v = parseFloat(val) || 0, p = parseInt(parc) || 1;
            if (p <= 1 || v <= 0) return 'À vista';
            return `${p}x de ${formatCurrencyPlain(v / p, true)}`;
        },

        updateInstallmentPreview() {
            const el = document.getElementById('installmentPreview');
            if (el) el.textContent = this._installmentText(document.getElementById('txValor')?.value, document.getElementById('txParcelas')?.value);
        },

        _isSaving: false,
        save(isEdit, keepOpen = false) {
            if (this._isSaving) return;
            const id = document.getElementById('txId').value || generateId();
            const valor = parseFloat(document.getElementById('txValor').value);
            const data = document.getElementById('txData').value;
            const tipo = this._modalTipo;

            if (!valor || valor <= 0 || !data) { App.ui.toast('Preencha valor e data.', 'error'); return; }

            let categoria = 'Transferência';
            let descricao = sanitizeInput(document.getElementById('txDescricao').value);
            let conta = AccountService.getAccounts()[0];
            let contaOrigem = null;
            let contaDestino = null;
            let cardId = null;
            let recorrente = false;
            const parcelas = parseInt(document.getElementById('txParcelas')?.value) || 1;

            if (tipo === 'transferencia') {
                contaOrigem = (document.getElementById('txContaOrigem')?.value || '').replace(/^acc:/, '');
                contaDestino = (document.getElementById('txContaDestino')?.value || '').replace(/^acc:/, '');
                if (!contaOrigem || !contaDestino || contaOrigem === contaDestino) {
                    App.ui.toast('Escolha contas diferentes para origem e destino.', 'error');
                    return;
                }
                conta = contaOrigem;
                descricao = descricao || `Transferência ${contaOrigem} → ${contaDestino}`;
            } else {
                categoria = document.getElementById('txCategoria')?.value || this._getCategories(tipo)[0];
                descricao = descricao || categoria;
                const contaRaw = document.getElementById('txConta')?.value || `acc:${AccountService.getAccounts()[0]}`;
                recorrente = !!document.getElementById('txRecorrente')?.checked;
                if (contaRaw.startsWith('card:')) {
                    cardId = contaRaw.substring(5);
                    const card = App.state.cards.find(c => c.id === cardId);
                    conta = card ? `Cartão ${card.nome}` : 'Cartão';
                } else if (contaRaw.startsWith('acc:')) {
                    conta = contaRaw.substring(4);
                }
            }

            const saveBtn = document.getElementById('btnSaveTx');
            this._isSaving = true;
            if (saveBtn) saveBtn.disabled = true;
            try {
                const buildCleanInstallmentUpdate = (baseTx, nextDate) => {
                    const updated = {
                        ...baseTx,
                        data: nextDate,
                        valor,
                        tipo,
                        categoria,
                        conta,
                        cardId: tipo === 'transferencia' ? null : cardId,
                        descricao,
                        recorrente: tipo === 'transferencia' ? false : (baseTx.recorrente || false)
                    };
                    if (tipo === 'transferencia') {
                        updated.contaOrigem = contaOrigem;
                        updated.contaDestino = contaDestino;
                    } else {
                        delete updated.contaOrigem;
                        delete updated.contaDestino;
                    }
                    if (tipo === 'transferencia' || !updated.cardId) {
                        delete updated.installmentGroupId;
                        updated.parcelas = 1;
                        updated.parcelaAtual = 1;
                    }
                    return updated;
                };

                if (isEdit) {
                    const oldIdx = App.state.transactions.findIndex(t => t.id === id);
                    const old = oldIdx !== -1 ? App.state.transactions[oldIdx] : null;

                    if (old && old.installmentGroupId && old.parcelas > 1) {
                        const scope = document.querySelector('input[name="txEditScope"]:checked')?.value || 'single';
                        if (scope === 'future') {
                            const dateChanged = old.data !== data;
                            const newBaseDate = parseDate(data);
                            const startParcela = old.parcelaAtual || 1;
                            let updatedCount = 0;

                            App.state.transactions = App.state.transactions.map(t => {
                                if (t.installmentGroupId === old.installmentGroupId && (t.parcelaAtual || 1) >= startParcela) {
                                    let updatedDate = t.data;
                                    if (dateChanged) {
                                        const dt = addMonthsSafe(newBaseDate, (t.parcelaAtual || 1) - startParcela);
                                        updatedDate = parseDateToISO(dt);
                                    }
                                    updatedCount++;
                                    return buildCleanInstallmentUpdate(t, updatedDate);
                                }
                                return t;
                            });
                            App.saveData();
                            App.ui.closeModal();
                            App.ui.toast(`${updatedCount} parcela${updatedCount !== 1 ? 's' : ''} atualizada${updatedCount !== 1 ? 's' : ''}!`, 'success');
                            App.refreshAll();
                            return;
                        } else {
                            App.state.transactions[oldIdx] = buildCleanInstallmentUpdate(old, data);
                            App.saveData();
                            App.ui.closeModal();
                            App.ui.toast(`Parcela ${old.parcelaAtual}/${old.parcelas} atualizada!`, 'success');
                            App.refreshAll();
                            return;
                        }
                    } else {
                        const updatedTx = {
                            ...(old || {}),
                            id, data, valor, tipo, categoria, conta, cardId, descricao,
                            recorrente: tipo === 'transferencia' ? false : recorrente,
                            parcelas: old?.parcelas || 1,
                            parcelaAtual: old?.parcelaAtual || 1
                        };
                        if (tipo === 'transferencia') {
                            updatedTx.contaOrigem = contaOrigem;
                            updatedTx.contaDestino = contaDestino;
                        } else {
                            delete updatedTx.contaOrigem;
                            delete updatedTx.contaDestino;
                        }
                        if (oldIdx !== -1) App.state.transactions[oldIdx] = updatedTx;
                        else App.state.transactions.push(updatedTx);
                    }
                } else if (cardId && tipo === 'saida' && parcelas > 1) {
                    const groupId = generateId();
                    const baseVal = Math.floor((valor / parcelas) * 100) / 100;
                    const lastVal = Math.round((valor - baseVal * (parcelas - 1)) * 100) / 100;
                    const baseDate = parseDate(data);
                    for (let i = 0; i < parcelas; i++) {
                        const dt = addMonthsSafe(baseDate, i);
                        App.state.transactions.push({
                            id: generateId(), data: parseDateToISO(dt),
                            valor: i === parcelas - 1 ? lastVal : baseVal,
                            tipo, categoria, conta, cardId, descricao,
                            recorrente: false, parcelas, parcelaAtual: i + 1, installmentGroupId: groupId
                        });
                    }
                } else {
                    const newTx = {
                        id, data, valor, tipo, categoria, conta, cardId, descricao,
                        recorrente: tipo === 'transferencia' ? false : recorrente,
                        parcelas: 1, parcelaAtual: 1
                    };
                    if (tipo === 'transferencia') {
                        newTx.contaOrigem = contaOrigem;
                        newTx.contaDestino = contaDestino;
                    }
                    App.state.transactions.push(newTx);
                }

                App.saveData();
                App.ui.toast(tipo === 'transferencia' ? 'Transferência salva!' : 'Anotação salva!', 'success');
                App.refreshAll();
                if (keepOpen && !isEdit) {
                    const vEl = document.getElementById('txValor');
                    const descEl = document.getElementById('txDescricao');
                    const parcEl = document.getElementById('txParcelas');
                    const hintEl = document.getElementById('modalAutoCatHint');
                    if (vEl) vEl.value = '';
                    if (descEl) descEl.value = '';
                    if (parcEl) parcEl.value = '1';
                    if (hintEl) hintEl.style.display = 'none';
                    this._modalCatManuallyChanged = false;
                    this.updateInstallmentPreview();
                    if (tipo !== 'transferencia') this.renderModalCategoryChips();
                    if (vEl) vEl.focus();
                } else {
                    App.ui.closeModal();
                }
            } finally {
                this._isSaving = false;
                if (saveBtn) saveBtn.disabled = false;
            }
        },

        delete(id) {
            const tx = App.state.transactions.find(t => t.id === id);
            if (!tx) return;
            if (tx.installmentGroupId && tx.parcelas > 1) {
                App.ui.openModal(
                    'Excluir compra parcelada',
                    `<p>Esta anotação faz parte de um parcelamento (<strong>${tx.parcelaAtual}/${tx.parcelas}</strong>). O que deseja excluir?</p>`,
                    `<button class="btn btn-ghost" onclick="App.ui.closeModal()">Cancelar</button>
                     <button class="btn btn-secondary" id="btnDelSingleInst">Apenas esta parcela</button>
                     <button class="btn btn-danger" id="btnDelAllInst">Todas as parcelas</button>`
                );
                document.getElementById('btnDelSingleInst').onclick = () => {
                    App.state.transactions = App.state.transactions.filter(t => t.id !== id);
                    App.saveData();
                    App.ui.closeModal();
                    App.ui.toast('Parcela excluída.', 'success');
                    App.refreshAll();
                };
                document.getElementById('btnDelAllInst').onclick = () => {
                    App.state.transactions = App.state.transactions.filter(t => t.installmentGroupId !== tx.installmentGroupId);
                    App.saveData();
                    App.ui.closeModal();
                    App.ui.toast('Todas as parcelas foram excluídas.', 'success');
                    App.refreshAll();
                };
                return;
            }
            App.ui.confirm('Excluir esta anotação?', () => {
                App.state.transactions = App.state.transactions.filter(t => t.id !== id);
                App.saveData();
                App.ui.closeModal();
                App.ui.toast('Anotação excluída.', 'success');
                App.refreshAll();
            });
        },

        duplicate(id) {
            const orig = App.state.transactions.find(t => t.id === id);
            if (!orig) return;
            App.state.transactions.push({ ...orig, id: generateId(), data: getTodayISO(), installmentGroupId: undefined, parcelas: 1, parcelaAtual: 1, isInvoicePayment: false, paidCardId: undefined, invoiceMonth: undefined });
            App.saveData();
            App.ui.toast('Anotação duplicada!', 'success');
            this.refresh();
        },

        sortBy(field) {
            this.sortDirection = (this.sortField === field && this.sortDirection === 'desc') ? 'asc' : 'desc';
            this.sortField = field;
            this.refresh();
        },

        clearFilters() {
            ['filterSearch', 'filterDateStart', 'filterDateEnd'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
            document.getElementById('filterType').value = 'all';
            document.getElementById('filterCategory').value = 'all';
            this.refresh();
        },

        refresh() {
            App.monthSelector.renderTxControls();
            this.initQuickBar();
            const search = (document.getElementById('filterSearch')?.value || '').toLowerCase();
            const type = document.getElementById('filterType')?.value || 'all';
            const cat = document.getElementById('filterCategory')?.value || 'all';
            const ds = document.getElementById('filterDateStart')?.value || '';
            const de = document.getElementById('filterDateEnd')?.value || '';

            const allCats = [...new Set(App.state.transactions.map(t => t.categoria).filter(Boolean))].sort();
            const catSel = document.getElementById('filterCategory');
            if (catSel) {
                const prev = catSel.value;
                catSel.innerHTML = '<option value="all">Todas</option>' + allCats.map(c => `<option value="${escapeAttr(c)}" ${c === prev ? 'selected' : ''}>${sanitizeInput(c)}</option>`).join('');
            }

            let list = [...App.state.transactions];
            if (!App.monthSelector.txShowAllMonths && !ds && !de && App.monthSelector.txYM) {
                list = list.filter(t => t.data && t.data.startsWith(App.monthSelector.txYM));
            }
            if (search) list = list.filter(t => (t.descricao || '').toLowerCase().includes(search) || (t.categoria || '').toLowerCase().includes(search) || (t.conta || '').toLowerCase().includes(search) || (t.contaDestino || '').toLowerCase().includes(search));
            if (type !== 'all') list = list.filter(t => t.tipo === type);
            if (cat !== 'all') list = list.filter(t => t.categoria === cat);
            if (ds) list = list.filter(t => t.data >= ds);
            if (de) list = list.filter(t => t.data <= de);

            const dir = this.sortDirection === 'asc' ? 1 : -1;
            list.sort((a, b) => {
                if (this.sortField === 'valor') return (a.valor - b.valor) * dir;
                return String(a[this.sortField] || '').localeCompare(String(b[this.sortField] || '')) * dir;
            });

            document.getElementById('transactionCount').textContent = `${list.length} anotaç${list.length === 1 ? 'ão' : 'ões'}`;
            const tb = document.getElementById('transactionsTableBody');
            const mList = document.getElementById('transactionsMobileList');
            if (list.length === 0) {
                tb.innerHTML = '<tr><td colspan="6"><div class="empty-state"><i class="fas fa-inbox"></i><p>Nenhuma anotação encontrada.</p></div></td></tr>';
                if (mList) mList.innerHTML = '<div class="empty-state"><i class="fas fa-inbox"></i><p>Nenhuma anotação encontrada.</p></div>';
                return;
            }
            if (mList) {
                mList.innerHTML = list.map(t => {
                    const isTrf = t.tipo === 'transferencia';
                    const isInvPay = isInvoicePaymentTx(t);
                    const card = t.cardId ? App.state.cards.find(c => c.id === t.cardId) : null;
                    const contaTxt = isTrf
                        ? `${sanitizeInput(t.contaOrigem || t.conta)} → ${sanitizeInput(t.contaDestino || '')}`
                        : (isInvPay
                            ? `${sanitizeInput(t.conta)} → ${sanitizeInput(t.paidCardName || 'Cartão')}`
                            : (card ? sanitizeInput(card.nome) : sanitizeInput(t.conta)));
                    const catTxt = isTrf ? 'Transferência' : (isInvPay ? 'Pagto. Fatura' : sanitizeInput(t.categoria));
                    const parcTxt = t.parcelas > 1 ? ` ${t.parcelaAtual}/${t.parcelas}` : '';
                    const valHtml = isTrf
                        ? `<span class="mobile-card-amount text-accent">${formatCurrency(t.valor)}</span>`
                        : (isInvPay
                            ? `<span class="mobile-card-amount text-success">${formatCurrency(t.valor)}</span>`
                            : `<span class="mobile-card-amount ${t.tipo === 'entrada' ? 'amount-positive' : 'amount-negative'}">${formatSignedCurrency(t.valor, t.tipo === 'entrada' ? '+' : '-')}</span>`);

                    return `<div class="mobile-tx-card">
                        <div class="mobile-card-row-top">
                            <div class="mobile-card-title">${sanitizeInput(t.descricao)}${parcTxt ? `<span class="installment-badge">${parcTxt.trim()}</span>` : ''}</div>
                            ${valHtml}
                        </div>
                        <div class="mobile-card-row-bottom">
                            <div class="mobile-card-meta">
                                <span class="badge ${isTrf ? 'badge-info' : (isInvPay || t.tipo === 'entrada' ? 'badge-success' : 'badge-danger')}">${catTxt}</span>
                                <span>${contaTxt}</span>
                                <span>· ${formatDateBR(t.data)}</span>
                            </div>
                            <div class="mobile-card-actions">
                                ${!isInvPay ? `<button type="button" class="btn btn-ghost btn-sm" onclick="App.transactions.openModal(App.state.transactions.find(x=>x.id==='${t.id}'))" title="Editar"><i class="fas fa-edit"></i></button>` : ''}
                                <button type="button" class="btn btn-ghost btn-sm" onclick="App.transactions.duplicate('${t.id}')" title="Duplicar"><i class="fas fa-copy"></i></button>
                                <button type="button" class="btn btn-ghost btn-sm" onclick="App.transactions.delete('${t.id}')" title="Excluir"><i class="fas fa-trash"></i></button>
                            </div>
                        </div>
                    </div>`;
                }).join('');
            }
            tb.innerHTML = list.map(t => {
                const isTrf = t.tipo === 'transferencia';
                const isInvPay = isInvoicePaymentTx(t);
                const card = t.cardId ? App.state.cards.find(c => c.id === t.cardId) : null;
                const contaHtml = isTrf
                    ? `<span>${sanitizeInput(t.contaOrigem || t.conta)} <i class="fas fa-arrow-right" style="font-size:0.7rem;margin:0 4px;color:var(--text-muted);"></i> ${sanitizeInput(t.contaDestino || '')}</span>`
                    : (isInvPay
                        ? `<span>${sanitizeInput(t.conta)} <i class="fas fa-arrow-right" style="font-size:0.7rem;margin:0 4px;color:var(--text-muted);"></i> 💳 ${sanitizeInput(t.paidCardName || 'Cartão')}</span>`
                        : (card ? `<span class="card-badge"><i class="fas fa-credit-card"></i> ${sanitizeInput(card.nome)}</span>` : sanitizeInput(t.conta)));
                const parcHtml = t.parcelas > 1 ? `<span class="installment-badge">${t.parcelaAtual}/${t.parcelas}</span>` : '';
                const fixHtml = t.recorrente ? `<span class="badge badge-info" style="margin-left:6px;">Mensal</span>` : '';
                const badgeHtml = isTrf
                    ? `<span class="badge badge-info"><i class="fas fa-right-left"></i> Transferência</span>`
                    : (isInvPay
                        ? `<span class="badge badge-success"><i class="fas fa-check-circle"></i> Pagto. Fatura</span>`
                        : `<span class="badge ${t.tipo === 'entrada' ? 'badge-success' : 'badge-danger'}">${sanitizeInput(t.categoria)}</span>`);
                const valHtml = isTrf
                    ? `<span class="font-mono text-accent" style="font-weight:700;">${formatCurrency(t.valor)}</span>`
                    : (isInvPay
                        ? `<span class="font-mono text-success" style="font-weight:700;">${formatCurrency(t.valor)}</span>`
                        : `<span class="${t.tipo === 'entrada' ? 'amount-positive' : 'amount-negative'}">${formatSignedCurrency(t.valor, t.tipo === 'entrada' ? '+' : '-')}</span>`);

                return `<tr>
                    <td>${formatDateBR(t.data)}</td>
                    <td><strong>${sanitizeInput(t.descricao)}</strong>${parcHtml}${fixHtml}</td>
                    <td>${badgeHtml}</td>
                    <td>${contaHtml}</td>
                    <td class="text-right">${valHtml}</td>
                    <td style="white-space:nowrap;">
                        ${!isInvPay ? `<button class="btn btn-ghost btn-sm" onclick="App.transactions.openModal(App.state.transactions.find(x=>x.id==='${t.id}'))" title="Editar"><i class="fas fa-edit"></i></button>` : ''}
                        <button class="btn btn-ghost btn-sm" onclick="App.transactions.duplicate('${t.id}')" title="Duplicar"><i class="fas fa-copy"></i></button>
                        <button class="btn btn-ghost btn-sm" onclick="App.transactions.delete('${t.id}')" title="Excluir"><i class="fas fa-trash"></i></button>
                    </td>
                </tr>`;
            }).join('');
        }
    },

    /* ============================================================
       ORÇAMENTO MENSAL
       ============================================================ */
    budget: {
        openModal() {
            const now = new Date();
            const cats = (App.state.categories && App.state.categories.saida && App.state.categories.saida.length)
                ? App.state.categories.saida
                : DEFAULT_CATEGORIES.saida;
            const body = `
                <div class="form-group">
                    <label class="form-label">Categoria</label>
                    <select class="form-select" id="budgetCat">${cats.map(c => `<option value="${escapeAttr(c)}">${sanitizeInput(c)}</option>`).join('')}</select>
                </div>
                <div class="form-group">
                    <label class="form-label">Limite mensal (R$)</label>
                    <input type="number" step="0.01" min="1" class="form-input" id="budgetLimit" inputmode="decimal" placeholder="Ex: 800,00">
                </div>`;
            App.ui.openModal('Definir Limite Mensal', body, `<button class="btn btn-ghost" onclick="App.ui.closeModal()">Cancelar</button><button class="btn btn-primary" id="btnSaveBudget">Salvar</button>`);
            document.getElementById('btnSaveBudget').onclick = () => {
                const categoria = document.getElementById('budgetCat').value;
                const limite = parseFloat(document.getElementById('budgetLimit').value);
                if (!limite || limite <= 0) { App.ui.toast('Informe um limite válido.', 'error'); return; }
                App.state.budgets = App.state.budgets.filter(b => !(b.categoria === categoria && b.mes === now.getMonth() && b.ano === now.getFullYear()));
                App.state.budgets.push({ id: generateId(), categoria, limite, mes: now.getMonth(), ano: now.getFullYear() });
                App.saveData();
                App.ui.closeModal();
                App.ui.toast('Limite salvo!', 'success');
                this.refresh();
            };
        },
        refresh() {
            const now = new Date();
            const budgets = App.state.budgets.filter(b => b.mes === now.getMonth() && b.ano === now.getFullYear());
            const mt = App.metrics.getMonthlyTransactions();
            const totalLim = budgets.reduce((s, b) => s + b.limite, 0);
            const totalGasto = App.metrics.totalSaidas(mt);
            document.getElementById('budgetSummary').innerHTML = `
                <div class="metric-card"><div class="metric-top"><span class="metric-label">Limite Total</span><div class="metric-icon purple"><i class="fas fa-bullseye"></i></div></div><div class="metric-value">${formatCurrency(totalLim)}</div></div>
                <div class="metric-card"><div class="metric-top"><span class="metric-label">Gasto no Mês</span><div class="metric-icon red"><i class="fas fa-shopping-bag"></i></div></div><div class="metric-value">${formatCurrency(totalGasto)}</div></div>
                <div class="metric-card"><div class="metric-top"><span class="metric-label">Disponível</span><div class="metric-icon ${(totalLim - totalGasto) >= 0 ? 'green' : 'red'}"><i class="fas fa-scale-balanced"></i></div></div><div class="metric-value">${formatCurrency(totalLim - totalGasto)}</div></div>`;

            const listEl = document.getElementById('budgetList');
            if (budgets.length === 0) { listEl.innerHTML = '<div class="empty-state"><p>Nenhum limite definido para este mês.</p></div>'; return; }
            listEl.innerHTML = budgets.map(b => {
                const gasto = mt.filter(t => t.tipo === 'saida' && t.categoria === b.categoria).reduce((s, t) => s + t.valor, 0);
                const pct = Math.min(150, Math.round((gasto / b.limite) * 100));
                const cls = pct > 100 ? 'danger' : (pct >= 80 ? 'warning' : 'safe');
                return `<div class="mb-4">
                    <div class="flex-between">
                        <div><strong>${sanitizeInput(b.categoria)}</strong> <span class="badge badge-${pct > 100 ? 'danger' : (pct >= 80 ? 'warning' : 'success')}">${pct}%</span></div>
                        <div><span class="font-mono">${formatCurrency(gasto)}</span> / <span class="font-mono">${formatCurrency(b.limite)}</span> <button class="btn btn-ghost btn-sm" onclick="App.budget.delete('${b.id}')"><i class="fas fa-trash"></i></button></div>
                    </div>
                    <div class="progress-bar-container"><div class="progress-bar-fill ${cls}" style="width:${Math.min(100, pct)}%"></div></div>
                </div>`;
            }).join('');
        },
        delete(id) {
            App.state.budgets = App.state.budgets.filter(b => b.id !== id);
            App.saveData();
            this.refresh();
        }
    },

    /* ============================================================
       CARTEIRA DE INVESTIMENTOS (ESTILO INVESTIDOR 10)
       ============================================================ */
    portfolio: {
        _activeTab: 'carteira',
        _selectedClass: 'ALL',
        _searchTerm: '',
        _sortField: 'marketValue',
        _sortDirection: 'desc',
        _modalAssetType: 'STOCK',
        _modalOpType: 'BUY',
        _modalFiMode: 'cdi_pct',
        _editingOpId: null,

        getTickers() { return [...new Set(App.state.operations.map(o => o.ticker ? o.ticker.toUpperCase() : '').filter(Boolean))]; },
        getCurrentPrices() {
            const p = {};
            this.getTickers().forEach(t => { const c = MarketService.getCachedPrice(t); if (c > 0) p[t] = c; });
            return p;
        },
        getPositions() { return PositionEngine.calculatePositions(App.state.operations, this.getCurrentPrices()); },

        switchTab(tab) {
            this._activeTab = tab;
            document.querySelectorAll('.portfolio-tab-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-tab') === tab));
            document.querySelectorAll('.portfolio-tab-content').forEach(c => { c.style.display = c.getAttribute('data-tab') === tab ? 'block' : 'none'; });
            this.refresh();
        },

        selectClassFilter(cls) {
            this._selectedClass = this._selectedClass === cls ? 'ALL' : cls;
            this.renderClassSummary();
            this.renderPortfolio();
        },

        refresh() {
            const positions = this.getPositions();
            const ag = PositionEngine.calculateAggregates(positions);
            document.getElementById('portfolioCount').textContent = `${positions.length} ativo${positions.length !== 1 ? 's' : ''} · ${App.state.operations.length} lançamento${App.state.operations.length !== 1 ? 's' : ''}`;

            const syncEl = document.getElementById('portfolioLastSync');
            if (syncEl) {
                const extra = MarketService._lastSyncAt ? ` · Sincronizado às ${MarketService._lastSyncAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '';
                syncEl.textContent = `Cotações via Brapi · Renda Fixa via Banco Central${extra}`;
            }

            document.getElementById('portfolioMetrics').innerHTML = `
                <div class="metric-card"><div class="metric-top"><span class="metric-label">Patrimônio Investido</span><div class="metric-icon purple"><i class="fas fa-wallet"></i></div></div><div class="metric-value">${formatCurrency(ag.totalMarket)}</div><div class="metric-change">Aplicado: ${formatCurrency(ag.totalInvested)}</div></div>
                <div class="metric-card"><div class="metric-top"><span class="metric-label">Lucro / Prejuízo</span><div class="metric-icon ${ag.totalProfit >= 0 ? 'green' : 'red'}"><i class="fas fa-chart-line"></i></div></div><div class="metric-value ${ag.totalProfit >= 0 ? 'amount-positive' : 'amount-negative'}">${formatSignedCurrency(ag.totalProfit)}</div><div class="metric-change ${ag.totalReturn >= 0 ? 'positive' : 'negative'}">${ag.totalReturn >= 0 ? '+' : ''}${formatPercent(ag.totalReturn)}</div></div>
                <div class="metric-card"><div class="metric-top"><span class="metric-label">Proventos Recebidos</span><div class="metric-icon yellow"><i class="fas fa-hand-holding-dollar"></i></div></div><div class="metric-value amount-positive">${formatCurrency(ag.totalDividends)}</div><div class="metric-change">Yield on Cost: ${formatPercent(ag.yieldOnCost)}</div></div>
                <div class="metric-card"><div class="metric-top"><span class="metric-label">Ativos em Alta</span><div class="metric-icon blue"><i class="fas fa-trophy"></i></div></div><div class="metric-value">${ag.winners} / ${ag.totalPositions}</div><div class="metric-change">${ag.losers} em baixa</div></div>`;

            this.renderClassSummary();

            if (this._activeTab === 'carteira') this.renderPortfolio();
            else if (this._activeTab === 'proventos') this.renderDividendsTab();
            else if (this._activeTab === 'historico') this.renderHistory();
            else if (this._activeTab === 'operacoes') this.renderOperations();
        },

        renderClassSummary() {
            const positions = this.getPositions();
            const totalMarket = positions.reduce((s, p) => s + p.marketValue, 0);
            const bar = document.getElementById('portfolioClassBar');
            const cards = document.getElementById('portfolioClassCards');
            const pills = document.getElementById('portfolioClassFilters');
            if (!bar || !cards || !pills) return;

            const grouped = {};
            ASSET_TYPES.forEach(t => { grouped[t] = { type: t, value: 0, count: 0 }; });
            positions.forEach(p => {
                const t = ASSET_TYPES.includes(p.assetType) ? p.assetType : 'CUSTOM';
                grouped[t].value += p.marketValue;
                grouped[t].count++;
            });

            const activeClasses = Object.values(grouped).filter(g => g.count > 0);
            if (totalMarket <= 0 || activeClasses.length === 0) {
                bar.innerHTML = '';
                cards.innerHTML = '<p class="text-muted text-sm">Adicione investimentos para ver a distribuição por classe.</p>';
                pills.innerHTML = '';
                return;
            }

            bar.innerHTML = activeClasses.map(g => {
                const pct = (g.value / totalMarket) * 100;
                const meta = getAssetMeta(g.type);
                return `<div class="class-bar-segment" style="width:${pct.toFixed(2)}%;background:${meta.color};" title="${meta.label}: ${formatPercent(pct)}" onclick="App.portfolio.selectClassFilter('${g.type}')"></div>`;
            }).join('');

            cards.innerHTML = activeClasses.map(g => {
                const pct = (g.value / totalMarket) * 100;
                const meta = getAssetMeta(g.type);
                const isSel = this._selectedClass === g.type;
                return `<div class="class-summary-item ${isSel ? 'active' : ''}" onclick="App.portfolio.selectClassFilter('${g.type}')">
                    <div class="class-summary-top">
                        <span><span class="class-dot" style="background:${meta.color};"></span>${meta.label}</span>
                        <span>${formatPercent(pct)}</span>
                    </div>
                    <div class="class-summary-val">${formatCurrency(g.value)}</div>
                    <div class="class-summary-sub">${g.count} ativo${g.count !== 1 ? 's' : ''}</div>
                </div>`;
            }).join('');

            pills.innerHTML = `<button type="button" class="filter-pill ${this._selectedClass === 'ALL' ? 'active' : ''}" onclick="App.portfolio.selectClassFilter('ALL')">Todos (${positions.length})</button>` +
                activeClasses.map(g => {
                    const meta = getAssetMeta(g.type);
                    return `<button type="button" class="filter-pill ${this._selectedClass === g.type ? 'active' : ''}" onclick="App.portfolio.selectClassFilter('${g.type}')">${meta.label} (${g.count})</button>`;
                }).join('');
        },

        renderPortfolio() {
            let list = this.getPositions();
            if (this._selectedClass !== 'ALL') list = list.filter(p => p.assetType === this._selectedClass);
            if (this._searchTerm) {
                const q = this._searchTerm.toLowerCase();
                list = list.filter(p => p.ticker.toLowerCase().includes(q) || getAssetMeta(p.assetType).label.toLowerCase().includes(q));
            }
            const totalCarteira = list.reduce((s, p) => s + p.marketValue, 0) || 1;
            const dir = this._sortDirection === 'asc' ? 1 : -1;
            list.sort((a, b) => this._sortField === 'ticker' ? a.ticker.localeCompare(b.ticker) * dir : ((a[this._sortField] || 0) - (b[this._sortField] || 0)) * dir);

            const tb = document.getElementById('portfolioTableBody');
            const mPort = document.getElementById('portfolioMobileList');
            if (list.length === 0) {
                tb.innerHTML = '<tr><td colspan="8"><div class="empty-state"><i class="fas fa-chart-pie"></i><p>Nenhum ativo encontrado.</p></div></td></tr>';
                if (mPort) mPort.innerHTML = '<div class="empty-state"><i class="fas fa-chart-pie"></i><p>Nenhum ativo encontrado.</p></div>';
                return;
            }
            if (mPort) {
                mPort.innerHTML = list.map(p => {
                    const meta = getAssetMeta(p.assetType);
                    const share = (p.marketValue / totalCarteira) * 100;
                    const qtdInfo = p.isBond && p.bondInfo ? formatFixedIncomeFriendly(p.bondInfo) : `${p.quantity} un · PM ${formatCurrency(p.avgPrice)}`;
                    return `<div class="mobile-inv-card">
                        <div class="mobile-card-row-top">
                            <div class="mobile-card-title">${sanitizeInput(p.ticker)} <span class="asset-class-tag" style="background:${meta.bg};color:${meta.color};">${meta.label}</span></div>
                            <div class="mobile-card-amount">${formatCurrency(p.marketValue)}<div class="${p.profit >= 0 ? 'amount-positive' : 'amount-negative'}" style="font-size:0.72rem;">${p.profitPercent >= 0 ? '+' : ''}${formatPercent(p.profitPercent)}</div></div>
                        </div>
                        <div class="mobile-card-row-bottom">
                            <div class="mobile-card-meta">
                                <span>${qtdInfo}</span>
                                <span>· ${formatPercent(share)}</span>
                            </div>
                            <div class="mobile-card-actions">
                                <button type="button" class="btn btn-ghost btn-sm" onclick="App.portfolio.openOperationModal({ticker:'${escapeAttr(p.ticker)}',assetType:'${p.assetType}',operationType:'BUY'})" title="Aportar"><i class="fas fa-plus-circle" style="color:var(--success);"></i></button>
                                <button type="button" class="btn btn-ghost btn-sm" onclick="App.portfolio.openDividendModal('${escapeAttr(p.ticker)}')" title="Provento"><i class="fas fa-hand-holding-dollar" style="color:var(--warning);"></i></button>
                                <button type="button" class="btn btn-ghost btn-sm" onclick="MarketService.refreshSingleTicker('${escapeAttr(p.ticker)}')" title="Atualizar"><i class="fas fa-sync"></i></button>
                            </div>
                        </div>
                    </div>`;
                }).join('');
            }
            tb.innerHTML = list.map(p => {
                const meta = getAssetMeta(p.assetType);
                const share = (p.marketValue / totalCarteira) * 100;
                const badge = `<span class="asset-class-tag" style="background:${meta.bg};color:${meta.color};">${meta.label}</span>`;
                let qtyCol = `${p.quantity}`, avgCol = formatCurrency(p.avgPrice), curCol = p.hasQuote ? formatCurrency(p.currentPrice) : '<span class="badge badge-warning">Sem cotação</span>';
                if (p.isBond && p.bondInfo) {
                    const daysRem = p.bondInfo.maturityDate ? daysBetween(getTodayISO(), p.bondInfo.maturityDate) : null;
                    qtyCol = `<span class="badge badge-info">${formatFixedIncomeFriendly(p.bondInfo)}</span>${daysRem !== null ? `<span class="pct-share">${daysRem > 0 ? `Vence em ${daysRem}d` : 'Vencido'}</span>` : ''}`;
                    avgCol = formatCurrency(p.investedValue);
                    curCol = `${formatCurrency(p.marketValue)}${p.factorInfo && !p.factorInfo.isReliable ? '<span class="pct-share text-warning">Estimado</span>' : ''}`;
                }
                return `<tr>
                    <td><strong>${sanitizeInput(p.ticker)}</strong>${badge}</td>
                    <td>${qtyCol}</td>
                    <td>${avgCol}</td>
                    <td>${curCol}</td>
                    <td>${formatCurrency(p.investedValue)}</td>
                    <td><strong>${formatCurrency(p.marketValue)}</strong><span class="pct-share">${formatPercent(share)} da carteira</span></td>
                    <td><span class="${p.profit >= 0 ? 'amount-positive' : 'amount-negative'}">${formatSignedCurrency(p.profit)}</span><span class="pct-share ${p.profitPercent >= 0 ? 'text-success' : 'text-danger'}">${p.profitPercent >= 0 ? '+' : ''}${formatPercent(p.profitPercent)}</span></td>
                    <td class="text-right" style="white-space:nowrap;">
                        <button class="btn btn-ghost btn-sm" onclick="App.portfolio.openOperationModal({ticker:'${escapeAttr(p.ticker)}',assetType:'${p.assetType}',operationType:'BUY'})" title="Aportar"><i class="fas fa-plus-circle" style="color:var(--success);"></i></button>
                        <button class="btn btn-ghost btn-sm" onclick="App.portfolio.openDividendModal('${escapeAttr(p.ticker)}')" title="Provento"><i class="fas fa-hand-holding-dollar" style="color:var(--warning);"></i></button>
                        <button class="btn btn-ghost btn-sm" onclick="MarketService.refreshSingleTicker('${escapeAttr(p.ticker)}')" title="Atualizar"><i class="fas fa-sync"></i></button>
                    </td>
                </tr>`;
            }).join('');
        },

        /* ---------- PROVENTOS & META DE RENDA PASSIVA ---------- */
        renderDividendsTab() {
            const divs = [...(App.state.dividends || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
            const total = divs.reduce((s, d) => s + (d.value || 0), 0);
            document.getElementById('dividendsTotal').innerHTML = formatCurrency(total);

            const now = new Date();
            const curYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
            const monthDivs = divs.filter(d => d.date && d.date.startsWith(curYM)).reduce((s, d) => s + d.value, 0);
            const avg6m = (() => {
                let sum = 0;
                for (let i = 0; i < 6; i++) {
                    const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
                    const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
                    sum += divs.filter(d => d.date && d.date.startsWith(ym)).reduce((s, d) => s + d.value, 0);
                }
                return sum / 6;
            })();

            const goal = App.state.passiveIncomeGoal || 800;
            const pctGoal = Math.min(100, Math.round((avg6m / goal) * 100));

            document.getElementById('passiveIncomeGoalBox').innerHTML = `
                <div class="flex-between mb-2">
                    <div><span class="text-muted text-xs">MÉDIA MENSAL (6 MESES)</span><br><strong class="font-mono amount-positive" style="font-size:var(--font-size-lg);">${formatCurrency(avg6m)}/mês</strong></div>
                    <div class="text-right"><span class="text-muted text-xs">META MENSAL</span><br><strong class="font-mono" style="font-size:var(--font-size-lg);">${formatCurrency(goal)}/mês</strong></div>
                </div>
                <div class="progress-bar-container" style="height:10px;"><div class="progress-bar-fill safe" style="width:${pctGoal}%"></div></div>
                <div class="flex-between mt-2" style="font-size:var(--font-size-xs);">
                    <span class="text-muted">Este mês: <strong>${formatCurrency(monthDivs)}</strong> · Atingido: <strong>${pctGoal}%</strong></span>
                    <button type="button" class="btn btn-ghost btn-sm" onclick="App.portfolio.editPassiveGoal()"><i class="fas fa-pen"></i> Ajustar Meta</button>
                </div>`;

            App.charts.renderDividendsMonthly();

            const tb = document.getElementById('dividendsTableBody');
            const mDivs = document.getElementById('dividendsMobileCards');
            if (divs.length === 0) {
                tb.innerHTML = '<tr><td colspan="5"><div class="empty-state"><i class="fas fa-coins"></i><p>Nenhum provento registrado.</p></div></td></tr>';
                if (mDivs) mDivs.innerHTML = '<div class="empty-state"><i class="fas fa-coins"></i><p>Nenhum provento registrado.</p></div>';
                return;
            }
            if (mDivs) {
                mDivs.innerHTML = divs.map(d => `<div class="mobile-inv-card">
                    <div class="mobile-card-row-top">
                        <div class="mobile-card-title">${sanitizeInput(d.ticker)} <span class="badge badge-info">Provento</span></div>
                        <div class="mobile-card-amount amount-positive">${formatSignedCurrency(d.value, '+')}</div>
                    </div>
                    <div class="mobile-card-row-bottom">
                        <div class="mobile-card-meta">
                            <span>${sanitizeInput(d.notes || d.type || 'Provento')} · ${formatDateBR(d.date)}</span>
                        </div>
                        <div class="mobile-card-actions">
                            <button type="button" class="btn btn-ghost btn-sm" onclick="App.portfolio.editDividend('${d.id}')" title="Editar provento"><i class="fas fa-edit"></i></button>
                            <button type="button" class="btn btn-ghost btn-sm" onclick="App.portfolio.deleteDividend('${d.id}')" title="Excluir provento"><i class="fas fa-trash"></i></button>
                        </div>
                    </div>
                </div>`).join('');
            }
            tb.innerHTML = divs.map(d => `<tr>
                <td>${formatDateBR(d.date)}</td>
                <td><strong>${sanitizeInput(d.ticker)}</strong></td>
                <td>${sanitizeInput(d.notes || d.type || 'Provento')}</td>
                <td class="text-right amount-positive">${formatSignedCurrency(d.value, '+')}</td>
                <td style="white-space:nowrap;">
                    <button class="btn btn-ghost btn-sm" onclick="App.portfolio.editDividend('${d.id}')" title="Editar"><i class="fas fa-edit"></i></button>
                    <button class="btn btn-ghost btn-sm" onclick="App.portfolio.deleteDividend('${d.id}')" title="Excluir"><i class="fas fa-trash"></i></button>
                </td>
            </tr>`).join('');
        },

        editPassiveGoal() {
            const cur = App.state.passiveIncomeGoal || 800;
            App.ui.openModal(
                'Meta de Renda Passiva Mensal',
                `<div class="form-group"><label class="form-label">Quanto você quer receber por mês em dividendos/aluguéis (R$)?</label><input type="number" step="50" min="50" class="form-input quick-input-money" id="newPassiveGoal" value="${cur}"></div>`,
                `<button class="btn btn-ghost" onclick="App.ui.closeModal()">Cancelar</button><button class="btn btn-primary" id="btnSavePassiveGoal">Salvar Meta</button>`
            );
            document.getElementById('btnSavePassiveGoal').onclick = () => {
                const v = parseFloat(document.getElementById('newPassiveGoal').value);
                if (!v || v <= 0) { App.ui.toast('Informe um valor válido.', 'error'); return; }
                App.state.passiveIncomeGoal = v;
                App.saveData();
                App.ui.closeModal();
                App.ui.toast('Meta de renda passiva atualizada!', 'success');
                this.renderDividendsTab();
            };
        },

        _benchPeriod: '1A',
        _benchMode: 'pct',
        _benchVisible: { portfolio: true, selic: true, ipca: true, ibov: true },

        setBenchmarkPeriod(period) {
            this._benchPeriod = period;
            document.querySelectorAll('#benchmarkPeriodPills .chip-btn').forEach(b => {
                b.classList.toggle('active', b.getAttribute('data-period') === period);
            });
            this.renderHistory();
        },

        setBenchmarkMode(mode) {
            this._benchMode = mode;
            document.querySelectorAll('#benchmarkModeToggle .seg-btn').forEach(b => {
                b.classList.toggle('active', b.getAttribute('data-mode') === mode);
            });
            this.renderHistory();
        },

        toggleBenchmarkSeries(key) {
            this._benchVisible[key] = !this._benchVisible[key];
            const btn = document.querySelector(`#benchmarkSeriesToggles .bench-toggle[data-series="${key}"]`);
            if (btn) btn.classList.toggle('active', !!this._benchVisible[key]);
            this.renderHistory();
        },

        async refreshBenchmarks() {
            const btn = document.getElementById('btnRefreshBenchmarks');
            if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Atualizando'; }
            try {
                await BenchmarkService.ensureLoaded(true);
                App.ui.toast('Benchmarks (Selic, IPCA e Ibovespa) atualizados!', 'success');
                this.renderHistory();
            } catch (e) {
                App.ui.toast('Não foi possível atualizar benchmarks agora.', 'warning');
            } finally {
                if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-sync"></i> Atualizar'; }
            }
        },

        _buildMonthlyPortfolioTimeline() {
            const now = new Date();
            const curYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
            const ops = [...(App.state.operations || [])].filter(o => o.date).sort((a, b) => a.date.localeCompare(b.date));
            const snaps = [...(App.state.dailySnapshots || [])].filter(s => s.date).sort((a, b) => a.date.localeCompare(b.date));

            const dates = [...ops.map(o => o.date), ...snaps.map(s => s.date)].sort();
            if (dates.length === 0) return [];

            let startYM = dates[0].substring(0, 7);
            const nowY = now.getFullYear();
            if (this._benchPeriod === '3M') startYM = shiftYearMonth(curYM, -2);
            else if (this._benchPeriod === '6M') startYM = shiftYearMonth(curYM, -5);
            else if (this._benchPeriod === '1A') startYM = shiftYearMonth(curYM, -11);
            else if (this._benchPeriod === 'YTD') startYM = `${nowY}-01`;

            const earliestYM = dates[0].substring(0, 7);
            if (startYM < earliestYM) startYM = earliestYM;

            const months = [];
            let cursor = startYM;
            let guard = 0;
            while (cursor <= curYM && guard < 120) {
                months.push(cursor);
                cursor = shiftYearMonth(cursor, 1);
                guard++;
            }
            if (months.length === 1) {
                const prevYM = shiftYearMonth(months[0], -1);
                months.unshift(prevYM);
            }

            const snapByYM = {};
            snaps.forEach(s => { snapByYM[s.date.substring(0, 7)] = s; });

            const positionsNow = PositionEngine.calculatePositions(App.state.operations, App.portfolio.getCurrentPrices());
            const agNow = PositionEngine.calculateAggregates(positionsNow);
            const curEquity = Math.round((agNow.totalMarket + agNow.totalDividends) * 100) / 100;
            const curInvested = Math.round((agNow.totalInvested || 0) * 100) / 100;

            let lastEquity = 0;
            return months.map(ym => {
                let netContribCum = 0;
                let monthFlow = 0;
                ops.forEach(o => {
                    const oYM = o.date.substring(0, 7);
                    if (oYM > ym) return;
                    const amt = o.operationType === 'BUY'
                        ? ((parseFloat(o.quantity) || 0) * (parseFloat(o.unitPrice) || 0) + (parseFloat(o.fees) || 0) + (parseFloat(o.taxes) || 0))
                        : o.operationType === 'SELL'
                            ? -((parseFloat(o.quantity) || 0) * (parseFloat(o.unitPrice) || 0))
                            : 0;
                    netContribCum += amt;
                    if (oYM === ym) monthFlow += amt;
                });
                netContribCum = Math.max(0, Math.round(netContribCum * 100) / 100);

                let equity;
                if (ym === curYM) {
                    equity = curEquity;
                } else if (snapByYM[ym]) {
                    equity = snapByYM[ym].equity;
                } else if (netContribCum > 0) {
                    equity = Math.max(lastEquity + monthFlow, netContribCum);
                } else {
                    equity = lastEquity;
                }
                lastEquity = equity;
                const invested = (ym === curYM && curInvested > 0) ? curInvested : (snapByYM[ym]?.invested || netContribCum);
                const retPct = invested > 0 ? ((equity - invested) / invested) * 100 : 0;
                return { ym, equity, invested, monthFlow, retPct: Math.round(retPct * 100) / 100 };
            });
        },

        renderHistory() {
            BenchmarkService.init();
            if (!BenchmarkService._isFresh() && navigator.onLine && !BenchmarkService._isLoading) {
                BenchmarkService.ensureLoaded(false).then(() => {
                    if (App.state.currentScreen === 'investments') this.renderHistory();
                });
            }

            const hist = SnapshotService.getHistory(365);
            const timeline = this._buildMonthlyPortfolioTimeline();
            App.charts.destroy('history');

            const statusEl = document.getElementById('benchmarkStatus');
            if (statusEl) {
                const ts = BenchmarkService._cache?.fetchedAt;
                const src = BenchmarkService._cache?.ibovSource || '^BVSP';
                statusEl.textContent = ts
                    ? `Selic & IPCA (Banco Central) · Ibovespa (${src}) · Atualizado em ${new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
                    : 'Compare sua carteira com Selic, Inflação (IPCA) e Ibovespa';
            }

            const summaryEl = document.getElementById('benchmarkSummaryCards');
            const canvas = toggleChartEmpty('chartHistory', timeline.length === 0, 'Adicione lançamentos na carteira para ver a evolução comparada');

            if (canvas && timeline.length > 0) {
                const months = timeline.map(t => t.ym);
                const labels = months.map(ym => formatYearMonthLabel(ym));
                const factors = BenchmarkService.getCumulativeFactors(months);
                const isPct = this._benchMode === 'pct';

                const baseRet = timeline[0].retPct;
                const portfolioPctSeries = timeline.map((t, i) => {
                    if (i === 0) return 0;
                    if (timeline[0].invested > 0) {
                        return Math.round((((1 + t.retPct / 100) / (1 + baseRet / 100)) - 1) * 10000) / 100;
                    }
                    return t.retPct;
                });
                const selicPctSeries = factors.selic.map(f => Math.round((f - 1) * 10000) / 100);
                const ipcaPctSeries = factors.ipca.map(f => Math.round((f - 1) * 10000) / 100);
                const ibovPctSeries = factors.ibov.map(f => f !== null ? Math.round((f - 1) * 10000) / 100 : null);

                const simulateBRL = (factorArr) => {
                    let bal = timeline[0].equity || timeline[0].invested || 0;
                    return timeline.map((t, i) => {
                        if (i === 0) return Math.round(bal * 100) / 100;
                        const prevF = factorArr[i - 1];
                        const curF = factorArr[i];
                        if (prevF && curF && prevF > 0) bal = bal * (curF / prevF);
                        bal = Math.max(0, bal + (t.monthFlow || 0));
                        return Math.round(bal * 100) / 100;
                    });
                };

                const portfolioBRL = timeline.map(t => t.equity);
                const selicBRL = factors.hasSelic ? simulateBRL(factors.selic) : [];
                const ipcaBRL = factors.hasIpca ? simulateBRL(factors.ipca) : [];
                const ibovBRL = factors.hasIbov ? simulateBRL(factors.ibov) : [];

                const lastIdx = timeline.length - 1;
                const pRet = portfolioPctSeries[lastIdx] || 0;
                const sRet = factors.hasSelic ? (selicPctSeries[lastIdx] || 0) : null;
                const iRet = factors.hasIpca ? (ipcaPctSeries[lastIdx] || 0) : null;
                const bRet = (factors.hasIbov && ibovPctSeries[lastIdx] !== null) ? ibovPctSeries[lastIdx] : null;
                const realGain = iRet !== null ? Math.round((((1 + pRet / 100) / (1 + iRet / 100)) - 1) * 10000) / 100 : null;
                const fmtPP = (v) => v === null ? '—' : `${v >= 0 ? '+' : ''}${formatPercent(v)}`;

                if (summaryEl) {
                    summaryEl.innerHTML = `
                        <div class="bench-kpi-card">
                            <div class="bench-kpi-label">Minha Carteira</div>
                            <div class="bench-kpi-value ${pRet >= 0 ? 'amount-positive' : 'amount-negative'}">${fmtPP(pRet)}</div>
                            <div class="bench-kpi-sub">Patrimônio: ${formatCurrency(portfolioBRL[lastIdx])}</div>
                        </div>
                        <div class="bench-kpi-card">
                            <div class="bench-kpi-label">Ganho Real (vs IPCA)</div>
                            <div class="bench-kpi-value ${realGain === null ? '' : (realGain >= 0 ? 'amount-positive' : 'amount-negative')}">${fmtPP(realGain)}</div>
                            <div class="bench-kpi-sub">IPCA no período: ${fmtPP(iRet)}</div>
                        </div>
                        <div class="bench-kpi-card">
                            <div class="bench-kpi-label">vs. Selic</div>
                            <div class="bench-kpi-value ${sRet === null ? '' : ((pRet - sRet) >= 0 ? 'amount-positive' : 'amount-negative')}">${sRet === null ? '—' : `${(pRet - sRet) >= 0 ? '+' : ''}${formatPercent(pRet - sRet)}`}</div>
                            <div class="bench-kpi-sub">Selic no período: ${fmtPP(sRet)}</div>
                        </div>
                        <div class="bench-kpi-card">
                            <div class="bench-kpi-label">vs. Ibovespa</div>
                            <div class="bench-kpi-value ${bRet === null ? '' : ((pRet - bRet) >= 0 ? 'amount-positive' : 'amount-negative')}">${bRet === null ? '—' : `${(pRet - bRet) >= 0 ? '+' : ''}${formatPercent(pRet - bRet)}`}</div>
                            <div class="bench-kpi-sub">Ibov no período: ${fmtPP(bRet)}</div>
                        </div>`;
                }

                const datasets = [];
                if (this._benchVisible.portfolio) {
                    datasets.push({
                        label: 'Minha Carteira',
                        data: isPct ? portfolioPctSeries : portfolioBRL,
                        borderColor: '#6c5ce7',
                        backgroundColor: 'rgba(108,92,231,0.12)',
                        fill: true,
                        tension: 0.3,
                        borderWidth: 2.5,
                        pointRadius: 2.5
                    });
                }
                if (this._benchVisible.selic && factors.hasSelic) {
                    datasets.push({
                        label: 'Selic',
                        data: isPct ? selicPctSeries : selicBRL,
                        borderColor: '#00b894',
                        backgroundColor: 'transparent',
                        fill: false,
                        tension: 0.25,
                        borderWidth: 2,
                        borderDash: [5, 4],
                        pointRadius: 1.5
                    });
                }
                if (this._benchVisible.ipca && factors.hasIpca) {
                    datasets.push({
                        label: 'IPCA (Inflação)',
                        data: isPct ? ipcaPctSeries : ipcaBRL,
                        borderColor: '#e17055',
                        backgroundColor: 'transparent',
                        fill: false,
                        tension: 0.25,
                        borderWidth: 2,
                        borderDash: [3, 3],
                        pointRadius: 1.5
                    });
                }
                if (this._benchVisible.ibov && factors.hasIbov) {
                    datasets.push({
                        label: 'Ibovespa',
                        data: isPct ? ibovPctSeries : ibovBRL,
                        borderColor: '#0984e3',
                        backgroundColor: 'transparent',
                        fill: false,
                        tension: 0.25,
                        borderWidth: 2,
                        pointRadius: 1.5
                    });
                }

                const c = App.charts._axisColors();
                App.charts.instances.history = new Chart(canvas.getContext('2d'), {
                    type: 'line',
                    data: { labels, datasets },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        interaction: { mode: 'index', intersect: false },
                        plugins: {
                            legend: { display: false },
                            tooltip: {
                                ...App.charts._tooltipConfig(),
                                callbacks: {
                                    label: (ctx) => {
                                        const v = ctx.parsed.y;
                                        if (v === null || v === undefined) return `${ctx.dataset.label}: —`;
                                        if (isPct) return `${ctx.dataset.label}: ${v >= 0 ? '+' : ''}${formatPercent(v)}`;
                                        return `${ctx.dataset.label}: ${isPrivacyMode() ? 'R$ ***,**' : formatCurrencyPlain(v)}`;
                                    }
                                }
                            }
                        },
                        scales: {
                            y: {
                                ticks: {
                                    color: c.text,
                                    callback: v => isPct ? `${v >= 0 ? '+' : ''}${v}%` : (isPrivacyMode() ? 'R$ ***' : formatCurrencyCompact(v))
                                },
                                grid: { color: c.grid }
                            },
                            x: { ticks: { color: c.text, maxTicksLimit: 10 }, grid: { display: false } }
                        }
                    }
                });
            } else if (summaryEl) {
                summaryEl.innerHTML = '';
            }

            const mRet = SnapshotService.getMonthlyReturns(), mKeys = Object.keys(mRet).sort().reverse();
            document.getElementById('monthlyReturns').innerHTML = mKeys.length ? mKeys.map(m => `<div class="flex-between" style="padding:5px 0;border-bottom:1px solid var(--border-light);font-size:var(--font-size-xs);"><span>${m}</span><strong class="${mRet[m] >= 0 ? 'amount-positive' : 'amount-negative'}">${mRet[m] >= 0 ? '+' : ''}${formatPercent(mRet[m])}</strong></div>`).join('') : '<p class="text-muted text-xs">Sem dados</p>';
            const aRet = SnapshotService.getAnnualReturns(), aKeys = Object.keys(aRet).sort().reverse();
            document.getElementById('annualReturns').innerHTML = aKeys.length ? aKeys.map(y => `<div class="flex-between" style="padding:5px 0;border-bottom:1px solid var(--border-light);font-size:var(--font-size-xs);"><span>${y}</span><strong class="${aRet[y] >= 0 ? 'amount-positive' : 'amount-negative'}">${aRet[y] >= 0 ? '+' : ''}${formatPercent(aRet[y])}</strong></div>`).join('') : '<p class="text-muted text-xs">Sem dados</p>';
            document.getElementById('snapshotList').innerHTML = [...hist].reverse().slice(0, 20).map(s => `<div class="flex-between" style="padding:6px 0;border-bottom:1px solid var(--border-light);font-size:var(--font-size-xs);"><span>${formatDateBR(s.date)}</span><strong class="font-mono">${formatCurrency(s.equity)}</strong></div>`).join('');
        },

        renderOperations() {
            const ops = [...App.state.operations].sort((a, b) => b.date.localeCompare(a.date));
            document.getElementById('operationsCount').textContent = `${ops.length} lançamento${ops.length !== 1 ? 's' : ''}`;
            const tb = document.getElementById('operationsTableBody');
            const mOps = document.getElementById('operationsMobileList');
            if (ops.length === 0) {
                tb.innerHTML = '<tr><td colspan="8"><div class="empty-state"><p>Nenhum lançamento.</p></div></td></tr>';
                if (mOps) mOps.innerHTML = '<div class="empty-state"><p>Nenhum lançamento.</p></div>';
                return;
            }
            if (mOps) {
                mOps.innerHTML = ops.map(op => {
                    const om = getOperationMeta(op.operationType), am = getAssetMeta(op.assetType);
                    const tot = op.operationType === 'DIVIDEND' ? (op.value || 0) : ((op.quantity || 0) * (op.unitPrice || 0) + (op.fees || 0) + (op.taxes || 0));
                    return `<div class="mobile-inv-card">
                        <div class="mobile-card-row-top">
                            <div class="mobile-card-title">${sanitizeInput(op.ticker)} <span class="badge ${om.badge}">${om.label}</span></div>
                            <div class="mobile-card-amount">${formatCurrency(tot)}</div>
                        </div>
                        <div class="mobile-card-row-bottom">
                            <div class="mobile-card-meta">
                                <span>${am.label} · ${op.quantity ? op.quantity + ' un' : 'Provento'} · ${formatDateBR(op.date)}</span>
                            </div>
                            <div class="mobile-card-actions">
                                <button type="button" class="btn btn-ghost btn-sm" onclick="App.portfolio.editOperation('${op.id}')" title="Editar lançamento"><i class="fas fa-edit"></i></button>
                                <button type="button" class="btn btn-ghost btn-sm" onclick="App.portfolio.deleteOperation('${op.id}')" title="Excluir lançamento"><i class="fas fa-trash"></i></button>
                            </div>
                        </div>
                    </div>`;
                }).join('');
            }
            tb.innerHTML = ops.map(op => {
                const om = getOperationMeta(op.operationType), am = getAssetMeta(op.assetType);
                const tot = op.operationType === 'DIVIDEND' ? (op.value || 0) : ((op.quantity || 0) * (op.unitPrice || 0) + (op.fees || 0) + (op.taxes || 0));
                return `<tr><td>${formatDateBR(op.date)}</td><td><strong>${sanitizeInput(op.ticker)}</strong></td><td><span class="asset-class-tag" style="background:${am.bg};color:${am.color};">${am.label}</span></td><td><span class="badge ${om.badge}">${om.label}</span></td><td>${op.quantity || '—'}</td><td>${op.unitPrice ? formatCurrency(op.unitPrice) : '—'}</td><td><strong>${formatCurrency(tot)}</strong></td><td style="white-space:nowrap;"><button class="btn btn-ghost btn-sm" onclick="App.portfolio.editOperation('${op.id}')" title="Editar lançamento"><i class="fas fa-edit"></i></button><button class="btn btn-ghost btn-sm" onclick="App.portfolio.deleteOperation('${op.id}')" title="Excluir lançamento"><i class="fas fa-trash"></i></button></td></tr>`;
            }).join('');
        },

        editOperation(id) {
            const op = App.state.operations.find(o => o.id === id);
            if (!op) return;
            if (op.operationType === 'DIVIDEND') {
                this.openDividendModal(op.ticker, op);
                return;
            }
            this.openOperationModal(op, true);
        },

        openOperationModal(defaults = {}, isEdit = false) {
            this._editingOpId = isEdit ? (defaults.id || null) : null;
            this._modalAssetType = ASSET_TYPES.includes(defaults.assetType) ? defaults.assetType : 'STOCK';
            this._modalOpType = defaults.operationType || 'BUY';
            const fi = defaults.fixedIncome || {};
            const fiParsed = getFixedIncomeModeFromData(fi);
            this._modalFiMode = fiParsed.mode;
            const meta = getAssetMeta(this._modalAssetType);
            const cachedPrice = defaults.ticker ? MarketService.getCachedPrice(defaults.ticker) : '';
            const priceVal = (defaults.unitPrice !== undefined && defaults.unitPrice !== null && defaults.unitPrice !== '') ? defaults.unitPrice : (cachedPrice || '');
            const hasAdvanced = isEdit && ((defaults.fees || 0) > 0 || (defaults.taxes || 0) > 0 || !!(defaults.notes && defaults.notes.trim()));

            const body = `
                <div class="form-group">
                    <label class="form-label">Tipo de Investimento</label>
                    <div class="asset-type-grid" id="opAssetTypeGrid">
                        ${ASSET_TYPES.map(t => {
                            const m = getAssetMeta(t);
                            return `<button type="button" class="asset-type-card ${t === this._modalAssetType ? 'active' : ''}" data-asset-type="${t}" onclick="App.portfolio.setModalAssetType('${t}')"><i class="fas ${m.icon}"></i><span>${m.label}</span></button>`;
                        }).join('')}
                    </div>
                </div>
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Ativo / Nome *</label>
                        <div class="input-with-action">
                            <input type="text" class="form-input" id="opTicker" value="${escapeAttr(defaults.ticker || '')}" placeholder="${meta.placeholder}" style="text-transform:uppercase;" oninput="App.portfolio.onTickerInput()">
                            <button type="button" class="btn btn-secondary btn-sm" id="btnFetchOpPrice" onclick="App.portfolio.fetchModalTickerPrice()" title="Buscar cotação"><i class="fas fa-search-dollar"></i></button>
                        </div>
                        <div id="opPopularChips" class="quick-date-row" style="flex-wrap:wrap;"></div>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Movimento</label>
                        <select class="form-select" id="opType" onchange="App.portfolio._modalOpType=this.value;App.portfolio.updateOpTotalPreview();">
                            <option value="BUY" ${this._modalOpType === 'BUY' ? 'selected' : ''}>Compra / Aplicação</option>
                            <option value="SELL" ${this._modalOpType === 'SELL' ? 'selected' : ''}>Venda / Resgate</option>
                            <option value="BONUS" ${this._modalOpType === 'BONUS' ? 'selected' : ''}>Bonificação</option>
                            <option value="SPLIT" ${this._modalOpType === 'SPLIT' ? 'selected' : ''}>Desdobramento</option>
                            <option value="REVERSE_SPLIT" ${this._modalOpType === 'REVERSE_SPLIT' ? 'selected' : ''}>Grupamento</option>
                        </select>
                    </div>
                </div>
                <div id="opFixedIncomeBox" style="${this._modalAssetType === 'BOND' ? '' : 'display:none;'}background:var(--bg-input);padding:12px 14px;border-radius:var(--radius-md);margin-bottom:14px;border:1px solid var(--border-color);">
                    <div class="form-label" style="margin-bottom:8px;">Renda Fixa — Como rende?</div>
                    <div class="quick-date-row mb-2" style="flex-wrap:wrap;">
                        ${FIXED_INCOME_PRESETS.map(p => `<button type="button" class="mini-pill" onclick="App.portfolio.applyFixedIncomePreset('${p.mode}',${p.rate},'${escapeAttr(p.name)}')">${p.label}</button>`).join('')}
                    </div>
                    <div class="form-row">
                        <div class="form-group" style="margin-bottom:6px;">
                            <label class="form-label">Indexador</label>
                            <select class="form-select" id="opFiMode" onchange="App.portfolio._modalFiMode=this.value;App.portfolio.updateFiRateLabel();">
                                <option value="cdi_pct" ${fiParsed.mode === 'cdi_pct' ? 'selected' : ''}>% do CDI</option>
                                <option value="selic" ${fiParsed.mode === 'selic' ? 'selected' : ''}>% da Selic</option>
                                <option value="ipca_plus" ${fiParsed.mode === 'ipca_plus' ? 'selected' : ''}>IPCA + (% ao ano)</option>
                                <option value="cdi_plus" ${fiParsed.mode === 'cdi_plus' ? 'selected' : ''}>CDI + (% ao ano)</option>
                                <option value="fixo" ${fiParsed.mode === 'fixo' ? 'selected' : ''}>Prefixado (% ao ano)</option>
                            </select>
                        </div>
                        <div class="form-group" style="margin-bottom:6px;">
                            <label class="form-label" id="opFiRateLabel">Percentual do CDI (%)</label>
                            <input type="number" step="0.01" class="form-input" id="opFiRate" value="${fiParsed.rate}">
                        </div>
                        <div class="form-group" style="margin-bottom:6px;">
                            <label class="form-label">Vencimento</label>
                            <input type="date" class="form-input" id="opFiMaturity" value="${fi.maturityDate || ''}">
                        </div>
                    </div>
                    <small class="form-hint">Rendimento calculado automaticamente com dados do Banco Central.</small>
                </div>
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label" id="opQtyLabel">${this._modalAssetType === 'BOND' ? 'Qtd. Títulos' : 'Quantidade *'}</label>
                        <input type="number" step="any" min="0.0001" class="form-input" id="opQty" inputmode="decimal" value="${defaults.quantity || ''}" placeholder="${this._modalAssetType === 'BOND' ? '1' : '100'}" oninput="App.portfolio.updateOpTotalPreview()">
                    </div>
                    <div class="form-group">
                        <label class="form-label" id="opPriceLabel">${this._modalAssetType === 'BOND' ? 'Valor Aplicado (R$) *' : 'Preço Unitário (R$) *'}</label>
                        <input type="number" step="0.01" min="0" class="form-input" id="opPrice" inputmode="decimal" value="${priceVal}" placeholder="0,00" oninput="App.portfolio.updateOpTotalPreview()">
                    </div>
                    <div class="form-group">
                        <label class="form-label">Data *</label>
                        <input type="date" class="form-input" id="opDate" value="${defaults.date || getTodayISO()}">
                        <div class="quick-date-row">
                            <button type="button" class="mini-pill" onclick="setInputDateQuick('opDate',0)">Hoje</button>
                            <button type="button" class="mini-pill" onclick="setInputDateQuick('opDate',-1)">Ontem</button>
                        </div>
                    </div>
                </div>
                <div class="op-total-banner">
                    <span style="font-size:var(--font-size-xs);font-weight:700;color:var(--text-secondary);text-transform:uppercase;">Total da Operação</span>
                    <span class="op-total-value secret-money" id="opTotalPreview">R$ 0,00</span>
                </div>
                <details class="advanced-details" ${hasAdvanced ? 'open' : ''}>
                    <summary><i class="fas fa-sliders"></i> Taxas, corretagem e observações (opcional)</summary>
                    <div class="form-row">
                        <div class="form-group"><label class="form-label">Corretagem / Taxas (R$)</label><input type="number" step="0.01" min="0" class="form-input" id="opFees" inputmode="decimal" value="${defaults.fees || 0}" oninput="App.portfolio.updateOpTotalPreview()"></div>
                        <div class="form-group"><label class="form-label">IR / Outros (R$)</label><input type="number" step="0.01" min="0" class="form-input" id="opTaxes" inputmode="decimal" value="${defaults.taxes || 0}" oninput="App.portfolio.updateOpTotalPreview()"></div>
                    </div>
                    <div class="form-group" style="margin-bottom:0;"><label class="form-label">Observações</label><input type="text" class="form-input" id="opNotes" value="${escapeAttr(defaults.notes || '')}" placeholder="Ex: Corretora, estratégia..."></div>
                </details>`;

            App.ui.openModal(isEdit ? 'Editar Lançamento de Investimento' : 'Novo Lançamento de Investimento', body, `<button class="btn btn-ghost" onclick="App.ui.closeModal()">Cancelar</button><button class="btn btn-primary" id="btnSaveOp">${isEdit ? 'Salvar Alterações' : 'Salvar Lançamento'}</button>`, 'lg');
            this.renderPopularTickerChips();
            this.updateFiRateLabel();
            this.updateOpTotalPreview();
            document.getElementById('btnSaveOp').onclick = () => this.saveOperation();
        },

        setModalAssetType(type) {
            this._modalAssetType = type;
            document.querySelectorAll('#opAssetTypeGrid .asset-type-card').forEach(b => b.classList.toggle('active', b.getAttribute('data-asset-type') === type));
            const meta = getAssetMeta(type);
            const tInp = document.getElementById('opTicker');
            if (tInp) tInp.placeholder = meta.placeholder;
            const fiBox = document.getElementById('opFixedIncomeBox');
            if (fiBox) fiBox.style.display = type === 'BOND' ? '' : 'none';
            const qtyLbl = document.getElementById('opQtyLabel');
            const prcLbl = document.getElementById('opPriceLabel');
            const qtyInp = document.getElementById('opQty');
            if (type === 'BOND') {
                if (qtyLbl) qtyLbl.textContent = 'Qtd. Títulos';
                if (prcLbl) prcLbl.textContent = 'Valor Aplicado (R$) *';
                if (qtyInp && !qtyInp.value) qtyInp.value = '1';
            } else {
                if (qtyLbl) qtyLbl.textContent = 'Quantidade *';
                if (prcLbl) prcLbl.textContent = 'Preço Unitário (R$) *';
            }
            this.renderPopularTickerChips();
            this.updateOpTotalPreview();
        },

        renderPopularTickerChips() {
            const box = document.getElementById('opPopularChips');
            if (!box) return;
            const list = POPULAR_TICKERS[this._modalAssetType] || [];
            box.innerHTML = list.slice(0, 6).map(t => `<button type="button" class="mini-pill" onclick="App.portfolio.pickPopularTicker('${t}')">${t}</button>`).join('');
        },

        pickPopularTicker(t) {
            const inp = document.getElementById('opTicker');
            if (inp) { inp.value = t; this.onTickerInput(); }
        },

        applyFixedIncomePreset(mode, rate, suggestedName) {
            this._modalFiMode = mode;
            const modeSel = document.getElementById('opFiMode');
            const rateInp = document.getElementById('opFiRate');
            const nameInp = document.getElementById('opTicker');
            if (modeSel) modeSel.value = mode;
            if (rateInp) rateInp.value = rate;
            if (nameInp && !nameInp.value.trim()) nameInp.value = suggestedName;
            const qtyInp = document.getElementById('opQty');
            if (qtyInp && !qtyInp.value) qtyInp.value = '1';
            this.updateFiRateLabel();
        },

        updateFiRateLabel() {
            const lbl = document.getElementById('opFiRateLabel');
            if (!lbl) return;
            const map = { cdi_pct: 'Percentual do CDI (%)', selic: 'Percentual da Selic (%)', ipca_plus: 'Taxa adicional ao IPCA (% a.a.)', cdi_plus: 'Taxa adicional ao CDI (% a.a.)', fixo: 'Taxa prefixada (% a.a.)' };
            lbl.textContent = map[this._modalFiMode] || 'Taxa (%)';
        },

        onTickerInput() {
            const raw = (document.getElementById('opTicker')?.value || '').trim().toUpperCase();
            if (!raw) return;
            const existingOp = App.state.operations.find(o => o.ticker && o.ticker.toUpperCase() === raw);
            if (existingOp && existingOp.assetType && existingOp.assetType !== this._modalAssetType) {
                this.setModalAssetType(existingOp.assetType);
            }
            const cached = MarketService.getCachedPrice(raw);
            const prcInp = document.getElementById('opPrice');
            if (cached > 0 && prcInp && !prcInp.value) { prcInp.value = cached; this.updateOpTotalPreview(); }
        },

        async fetchModalTickerPrice() {
            const raw = (document.getElementById('opTicker')?.value || '').trim().toUpperCase();
            if (!raw) { App.ui.toast('Digite o código do ativo primeiro.', 'warning'); return; }
            if (this._modalAssetType === 'BOND') { App.ui.toast('Renda fixa é calculada pelo indexador do Banco Central.', 'info'); return; }
            const btn = document.getElementById('btnFetchOpPrice');
            if (btn) btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
            const price = await MarketService.fetchPrice(raw, true);
            if (btn) btn.innerHTML = '<i class="fas fa-search-dollar"></i>';
            if (price > 0) {
                const prcInp = document.getElementById('opPrice');
                if (prcInp) { prcInp.value = price; this.updateOpTotalPreview(); }
                App.ui.toast(`Cotação de ${raw}: ${formatCurrencyPlain(price, true)}`, 'success');
            } else {
                App.ui.toast(`Cotação de ${raw} não encontrada online. Digite o preço manualmente.`, 'info');
            }
        },

        updateOpTotalPreview() {
            const el = document.getElementById('opTotalPreview');
            if (!el) return;
            const qty = parseFloat(document.getElementById('opQty')?.value) || 0;
            const prc = parseFloat(document.getElementById('opPrice')?.value) || 0;
            const fees = parseFloat(document.getElementById('opFees')?.value) || 0;
            const taxes = parseFloat(document.getElementById('opTaxes')?.value) || 0;
            el.textContent = isPrivacyMode() ? 'R$ ***,**' : formatCurrencyPlain(qty * prc + fees + taxes);
        },

        _isSavingOp: false,
        async saveOperation() {
            if (this._isSavingOp) return;
            const ticker = sanitizeInput(document.getElementById('opTicker').value).toUpperCase();
            const assetType = this._modalAssetType;
            const operationType = document.getElementById('opType').value;
            const date = document.getElementById('opDate').value;
            const quantity = parseFloat(document.getElementById('opQty').value);
            const unitPrice = parseFloat(document.getElementById('opPrice').value) || 0;
            const fees = parseFloat(document.getElementById('opFees')?.value) || 0;
            const taxes = parseFloat(document.getElementById('opTaxes')?.value) || 0;
            const notes = sanitizeInput(document.getElementById('opNotes')?.value || '');

            if (!ticker || !date || isNaN(quantity) || quantity <= 0) { App.ui.toast('Preencha o ativo, quantidade e data.', 'error'); return; }
            if ((operationType === 'BUY' || operationType === 'SELL') && unitPrice <= 0) { App.ui.toast('Informe o preço unitário / valor aplicado.', 'error'); return; }

            const saveBtn = document.getElementById('btnSaveOp');
            this._isSavingOp = true;
            if (saveBtn) saveBtn.disabled = true;
            try {
                let fixedIncome = undefined;
                if (assetType === 'BOND') {
                    const mode = document.getElementById('opFiMode')?.value || 'cdi_pct';
                    const rate = document.getElementById('opFiRate')?.value ?? 100;
                    const maturityDate = document.getElementById('opFiMaturity')?.value || '';
                    fixedIncome = buildFixedIncomeFromMode(mode, rate, maturityDate, '252');
                }

                const isEditing = !!this._editingOpId;
                const opPayload = {
                    id: this._editingOpId || generateId(),
                    ticker, assetType, operationType, date, quantity, unitPrice, fees, taxes, notes, fixedIncome
                };

                if (isEditing) {
                    const idx = App.state.operations.findIndex(o => o.id === this._editingOpId);
                    if (idx !== -1) App.state.operations[idx] = { ...App.state.operations[idx], ...opPayload };
                    else App.state.operations.push(opPayload);
                    this._editingOpId = null;
                } else {
                    App.state.operations.push(opPayload);
                }

                if (assetType !== 'BOND' && unitPrice > 0 && !MarketService.getCachedPrice(ticker)) {
                    MarketService._cache[ticker] = { price: unitPrice, timestamp: Date.now() };
                    App.state.marketCache = MarketService._cache;
                }

                App.saveData();
                App.ui.closeModal();
                SnapshotService.takeSnapshot();
                App.ui.toast(isEditing ? 'Lançamento atualizado!' : 'Lançamento salvo!', 'success');
                this.refresh();

                if (assetType === 'BOND' && fixedIncome && fixedIncome.indexer !== 'FIXO') {
                    IndexerService.getAccumulatedFactor(fixedIncome.indexer, date, getTodayISO(), fixedIncome, true).then(() => { SnapshotService.takeSnapshot(); App.refreshAll(); });
                } else if (assetType !== 'BOND' && navigator.onLine) {
                    MarketService.fetchPrice(ticker, true).then(p => { if (p > 0) { SnapshotService.takeSnapshot(); App.refreshAll(); } });
                }
            } finally {
                this._isSavingOp = false;
                if (saveBtn) saveBtn.disabled = false;
            }
        },

        deleteOperation(id) {
            App.ui.confirm('Excluir este lançamento?', () => {
                const op = App.state.operations.find(o => o.id === id);
                if (op && op.operationType === 'DIVIDEND') {
                    let removedById = false;
                    if (op.dividendId) {
                        const before = App.state.dividends.length;
                        App.state.dividends = App.state.dividends.filter(d => d.id !== op.dividendId);
                        removedById = App.state.dividends.length < before;
                    }
                    if (!removedById) {
                        const opTk = String(op.ticker || '').trim().toUpperCase();
                        const opDt = String(op.date || '').trim();
                        const opVal = Math.round((parseFloat(op.value) || 0) * 100) / 100;
                        const fallbackIdx = App.state.dividends.findIndex(d =>
                            String(d.ticker || '').trim().toUpperCase() === opTk &&
                            String(d.date || '').trim() === opDt &&
                            Math.round((parseFloat(d.value) || 0) * 100) / 100 === opVal
                        );
                        if (fallbackIdx !== -1) App.state.dividends.splice(fallbackIdx, 1);
                    }
                } else if (op && op.dividendId) {
                    App.state.dividends = App.state.dividends.filter(d => d.id !== op.dividendId);
                }
                App.state.operations = App.state.operations.filter(o => o.id !== id);
                App.saveData();
                SnapshotService.takeSnapshot();
                App.ui.toast('Lançamento excluído.', 'success');
                this.refresh();
            });
        },

        editDividend(divId) {
            const div = App.state.dividends.find(d => d.id === divId);
            let op = App.state.operations.find(o => o.operationType === 'DIVIDEND' && o.dividendId === divId);
            if (!op && div) {
                const dTk = String(div.ticker || '').trim().toUpperCase();
                const dDt = String(div.date || '').trim();
                const dVal = Math.round((parseFloat(div.value) || 0) * 100) / 100;
                op = App.state.operations.find(o =>
                    o.operationType === 'DIVIDEND' &&
                    String(o.ticker || '').trim().toUpperCase() === dTk &&
                    String(o.date || '').trim() === dDt &&
                    Math.round((parseFloat(o.value) || 0) * 100) / 100 === dVal
                );
                if (op && !op.dividendId) op.dividendId = divId;
            }
            if (op) {
                this.openDividendModal(op.ticker, op);
                return;
            }
            if (div) {
                const match = App.state.operations.find(o => o.ticker && o.ticker.toUpperCase() === String(div.ticker || '').toUpperCase() && o.operationType !== 'DIVIDEND');
                const compatOp = {
                    id: null,
                    dividendId: div.id,
                    ticker: div.ticker,
                    assetType: match ? match.assetType : 'STOCK',
                    operationType: 'DIVIDEND',
                    date: div.date,
                    value: div.value,
                    notes: div.notes || div.type || 'Provento'
                };
                this.openDividendModal(div.ticker, compatOp);
            }
        },

        openDividendModal(preTicker = '', editOp = null) {
            const isEdit = !!editOp;
            const tickers = this.getTickers();
            const initTicker = isEdit ? (editOp.ticker || '') : preTicker;
            const initValue = isEdit ? (editOp.value || '') : '';
            const initDate = isEdit ? (editOp.date || getTodayISO()) : getTodayISO();
            const initNotes = isEdit ? (editOp.notes || '') : '';
            const body = `
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Ativo *</label>
                        <input type="text" list="dividendTickerList" class="form-input" id="divTicker" value="${escapeAttr(initTicker)}" placeholder="Ex: MXRF11, PETR4" style="text-transform:uppercase;">
                        <datalist id="dividendTickerList">${tickers.map(t => `<option value="${t}">`).join('')}</datalist>
                    </div>
                    <div class="form-group"><label class="form-label">Valor Recebido (R$) *</label><input type="number" step="0.01" min="0.01" class="form-input quick-input-money" id="divValue" inputmode="decimal" value="${initValue}" placeholder="0,00"></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label class="form-label">Data *</label><input type="date" class="form-input" id="divDate" value="${initDate}"></div>
                    <div class="form-group"><label class="form-label">Tipo / Observação</label><input type="text" class="form-input" id="divNotes" value="${escapeAttr(initNotes)}" placeholder="Ex: Rendimento FII, Dividendo, JCP"></div>
                </div>`;
            App.ui.openModal(
                isEdit ? 'Editar Provento' : 'Anotar Provento',
                body,
                `<button class="btn btn-ghost" onclick="App.ui.closeModal()">Cancelar</button><button class="btn btn-primary" id="btnSaveDiv">${isEdit ? 'Salvar Alterações' : 'Salvar Provento'}</button>`
            );
            let isSavingDiv = false;
            const saveDivBtn = document.getElementById('btnSaveDiv');
            saveDivBtn.onclick = () => {
                if (isSavingDiv) return;
                const ticker = sanitizeInput(document.getElementById('divTicker').value).toUpperCase();
                const value = parseFloat(document.getElementById('divValue').value);
                const date = document.getElementById('divDate').value;
                const notes = sanitizeInput(document.getElementById('divNotes').value) || 'Provento';
                if (!ticker || !value || value <= 0 || !date) { App.ui.toast('Preencha ativo, valor e data.', 'error'); return; }

                isSavingDiv = true;
                saveDivBtn.disabled = true;
                try {
                    const match = App.state.operations.find(o => o.ticker && o.ticker.toUpperCase() === ticker && o.operationType !== 'DIVIDEND');
                    if (isEdit) {
                        const opIdx = editOp.id ? App.state.operations.findIndex(o => o.id === editOp.id) : -1;
                        const resolvedAssetType = match ? match.assetType : (editOp.assetType || 'STOCK');
                        if (opIdx !== -1) {
                            App.state.operations[opIdx] = {
                                ...App.state.operations[opIdx],
                                dividendId: editOp.dividendId || App.state.operations[opIdx].dividendId,
                                ticker, assetType: resolvedAssetType,
                                date, notes, value
                            };
                        } else if (editOp.dividendId) {
                            App.state.operations.push({
                                id: generateId(),
                                dividendId: editOp.dividendId,
                                ticker,
                                assetType: resolvedAssetType,
                                operationType: 'DIVIDEND',
                                date,
                                quantity: 0,
                                unitPrice: 0,
                                fees: 0,
                                taxes: 0,
                                notes,
                                value
                            });
                        }
                        if (editOp.dividendId) {
                            const divIdx = App.state.dividends.findIndex(d => d.id === editOp.dividendId);
                            if (divIdx !== -1) App.state.dividends[divIdx] = { ...App.state.dividends[divIdx], ticker, date, value, notes };
                        }
                    } else {
                        const divId = generateId();
                        App.state.dividends.push({ id: divId, ticker, date, value, notes });
                        App.state.operations.push({ id: generateId(), dividendId: divId, ticker, assetType: match ? match.assetType : 'STOCK', operationType: 'DIVIDEND', date, quantity: 0, unitPrice: 0, fees: 0, taxes: 0, notes, value });
                    }
                    App.saveData();
                    App.ui.closeModal();
                    SnapshotService.takeSnapshot();
                    App.ui.toast(isEdit ? 'Provento atualizado!' : 'Provento registrado!', 'success');
                    this.refresh();
                } finally {
                    isSavingDiv = false;
                    if (saveDivBtn) saveDivBtn.disabled = false;
                }
            };
        },

        deleteDividend(id) {
            App.ui.confirm('Excluir este provento?', () => {
                const div = App.state.dividends.find(d => d.id === id);
                App.state.dividends = App.state.dividends.filter(d => d.id !== id);
                const beforeOps = App.state.operations.length;
                App.state.operations = App.state.operations.filter(o => o.dividendId !== id);
                if (div && App.state.operations.length === beforeOps) {
                    const dTk = String(div.ticker || '').trim().toUpperCase();
                    const dDt = String(div.date || '').trim();
                    const dVal = Math.round((parseFloat(div.value) || 0) * 100) / 100;
                    const fallbackIdx = App.state.operations.findIndex(o =>
                        o.operationType === 'DIVIDEND' &&
                        String(o.ticker || '').trim().toUpperCase() === dTk &&
                        String(o.date || '').trim() === dDt &&
                        Math.round((parseFloat(o.value) || 0) * 100) / 100 === dVal
                    );
                    if (fallbackIdx !== -1) App.state.operations.splice(fallbackIdx, 1);
                }
                App.saveData();
                SnapshotService.takeSnapshot();
                App.ui.toast('Provento excluído.', 'success');
                this.refresh();
            });
        },

        exportOperationsCSV() {
            const headers = ['Data', 'Ativo', 'Classe', 'Movimento', 'Quantidade', 'Preco_Unitario', 'Taxas', 'Valor_Provento', 'Observacoes'];
            const rows = App.state.operations.map(o => [o.date, o.ticker, o.assetType, o.operationType, o.quantity || 0, o.unitPrice || 0, (o.fees || 0) + (o.taxes || 0), o.value || 0, `"${(o.notes || '').replace(/"/g, '""')}"`].join(','));
            const blob = new Blob(['\ufeff' + [headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
            const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `financepro_lancamentos_${getTodayISO()}.csv`; a.click();
            App.ui.toast('CSV exportado!', 'success');
        },

        exportPortfolioJSON() {
            const payload = {
                exportedAt: new Date().toISOString(),
                operations: App.state.operations,
                dividends: App.state.dividends,
                assetScores: App.state.assetScores,
                customFundamentals: App.state.customFundamentals,
                passiveIncomeGoal: App.state.passiveIncomeGoal
            };
            const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
            const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `financepro_carteira_${getTodayISO()}.json`; a.click();
            App.ui.toast('Carteira exportada em JSON!', 'success');
        },

        importCSV() {
            const input = document.createElement('input');
            input.type = 'file'; input.accept = '.csv,.json';
            input.onchange = (e) => {
                const file = e.target.files[0]; if (!file) return;
                const reader = new FileReader();
                reader.onload = (ev) => {
                    try {
                        const txt = String(ev.target.result || '').trim();
                        const normTicker = (t) => String(t || '').trim().toUpperCase();
                        const normNum = (v, dec = 6) => Number(parseFloat(v) || 0).toFixed(dec);
                        const getOpSig = (op) => {
                            const opType = String(op.operationType || 'BUY').toUpperCase();
                            const dt = String(op.date || '').trim();
                            const tk = normTicker(op.ticker);
                            if (opType === 'DIVIDEND') {
                                const val = op.value !== undefined && op.value !== null ? op.value : ((parseFloat(op.quantity) || 0) * (parseFloat(op.unitPrice) || 0));
                                return `${dt}|${tk}|DIVIDEND|${normNum(val, 2)}`;
                            }
                            return `${dt}|${tk}|${opType}|${normNum(op.quantity, 6)}|${normNum(op.unitPrice, 6)}`;
                        };
                        const getDivSig = (dv) => `${String(dv.date || '').trim()}|${normTicker(dv.ticker)}|DIVIDEND|${normNum(dv.value, 2)}`;

                        const existingOpSigs = new Set(App.state.operations.map(getOpSig));
                        const existingDivSigs = new Set(App.state.dividends.map(getDivSig));

                        if (file.name.endsWith('.json') || txt.startsWith('{')) {
                            const parsed = JSON.parse(txt);
                            let importedCount = 0;
                            let skippedCount = 0;
                            const divIdMap = new Map();

                            if (Array.isArray(parsed.dividends)) {
                                parsed.dividends.forEach(dv => {
                                    if (!dv || !dv.ticker || !dv.date) return;
                                    const val = parseFloat(dv.value) || 0;
                                    if (val <= 0) return;
                                    const sig = getDivSig(dv);
                                    if (existingDivSigs.has(sig)) {
                                        const existingDiv = App.state.dividends.find(d => getDivSig(d) === sig);
                                        if (dv.id && existingDiv) divIdMap.set(dv.id, existingDiv.id);
                                        skippedCount++;
                                        return;
                                    }
                                    const newDivId = generateId();
                                    if (dv.id) divIdMap.set(dv.id, newDivId);
                                    App.state.dividends.push({ ...dv, id: newDivId, ticker: normTicker(dv.ticker), value: val });
                                    existingDivSigs.add(sig);
                                    importedCount++;
                                });
                            }

                            if (Array.isArray(parsed.operations)) {
                                parsed.operations.forEach(op => {
                                    if (!op || !op.ticker || !op.date) return;
                                    const sig = getOpSig(op);
                                    if (existingOpSigs.has(sig)) {
                                        skippedCount++;
                                        return;
                                    }
                                    const remappedOp = { ...op, id: generateId(), ticker: normTicker(op.ticker) };
                                    if (remappedOp.operationType === 'DIVIDEND' && remappedOp.dividendId && divIdMap.has(remappedOp.dividendId)) {
                                        remappedOp.dividendId = divIdMap.get(remappedOp.dividendId);
                                    }
                                    App.state.operations.push(remappedOp);
                                    existingOpSigs.add(sig);
                                    importedCount++;
                                });
                            }

                            if (parsed.assetScores && typeof parsed.assetScores === 'object') {
                                App.state.assetScores = { ...App.state.assetScores, ...parsed.assetScores };
                            }
                            App.saveData();
                            SnapshotService.takeSnapshot();
                            const dupMsg = skippedCount > 0 ? ` (${skippedCount} duplicado${skippedCount !== 1 ? 's' : ''} ignorado${skippedCount !== 1 ? 's' : ''})` : '';
                            App.ui.toast(`JSON importado: ${importedCount} registro${importedCount !== 1 ? 's' : ''} adicionado${importedCount !== 1 ? 's' : ''}${dupMsg}.`, 'success');
                            App.refreshAll();
                            return;
                        }

                        const lines = txt.split(/\r?\n/).filter(Boolean);
                        let count = 0;
                        let skipped = 0;
                        lines.forEach((line, idx) => {
                            if (idx === 0 && /data|ticker|ativo/i.test(line)) return;
                            const parts = line.split(/[;,]/).map(s => s.trim().replace(/^"|"$/g, ''));
                            if (parts.length < 2) return;
                            const date = parts[0], ticker = normTicker(parts[1]);
                            const assetType = ASSET_TYPES.includes((parts[2] || '').toUpperCase()) ? parts[2].toUpperCase() : 'STOCK';
                            const operationType = ['BUY', 'SELL', 'DIVIDEND', 'BONUS', 'SPLIT', 'REVERSE_SPLIT'].includes((parts[3] || '').toUpperCase()) ? parts[3].toUpperCase() : 'BUY';
                            const quantity = parseFloat(parts[4]) || 0, unitPrice = parseFloat(parts[5]) || 0;
                            if (!ticker || !date) return;

                            if (operationType === 'DIVIDEND') {
                                const value = parseFloat(parts[7]) || parseFloat(parts[5]) || 0;
                                if (value <= 0) return;
                                const sig = `${date}|${ticker}|DIVIDEND|${normNum(value, 2)}`;
                                if (existingOpSigs.has(sig) || existingDivSigs.has(sig)) {
                                    skipped++;
                                    return;
                                }
                                const divId = generateId();
                                App.state.dividends.push({ id: divId, ticker, date, value, type: parts[8] || 'Provento' });
                                App.state.operations.push({ id: generateId(), ticker, assetType, operationType: 'DIVIDEND', date, quantity: 0, unitPrice: 0, value, fees: 0, taxes: 0, notes: parts[8] || 'Importado', dividendId: divId });
                                existingOpSigs.add(sig);
                                existingDivSigs.add(sig);
                                count++;
                                return;
                            }

                            const newOp = { id: generateId(), ticker, assetType, operationType, date, quantity, unitPrice, fees: 0, taxes: 0, notes: parts[8] || 'Importado' };
                            const sig = getOpSig(newOp);
                            if (existingOpSigs.has(sig)) {
                                skipped++;
                                return;
                            }
                            App.state.operations.push(newOp);
                            existingOpSigs.add(sig);
                            count++;
                        });
                        App.saveData(); SnapshotService.takeSnapshot();
                        const dupMsg = skipped > 0 ? ` (${skipped} duplicado${skipped !== 1 ? 's' : ''} ignorado${skipped !== 1 ? 's' : ''})` : '';
                        App.ui.toast(`${count} lançamento${count !== 1 ? 's' : ''} importado${count !== 1 ? 's' : ''}${dupMsg}!`, 'success');
                        App.refreshAll();
                    } catch (err) { App.ui.toast('Erro ao importar arquivo.', 'error'); }
                };
                reader.readAsText(file);
            };
            input.click();
        }
    },

    /* ============================================================
       METAS FINANCEIRAS
       ============================================================ */
    goals: {
        openModal(goal = null) {
            const isEdit = !!goal, d = goal || { id: '', nome: '', valorAlvo: '', valorAtual: 0, dataLimite: '', cor: '#6c5ce7' };
            const body = `
                <div class="form-group"><label class="form-label">Nome da Meta *</label><input type="text" class="form-input" id="goalName" value="${escapeAttr(d.nome)}" placeholder="Ex: Reserva de Emergência"></div>
                <div class="form-row">
                    <div class="form-group"><label class="form-label">Valor Alvo (R$) *</label><input type="number" step="0.01" min="1" class="form-input" id="goalTarget" inputmode="decimal" value="${d.valorAlvo}"></div>
                    <div class="form-group"><label class="form-label">Valor Atual (R$)</label><input type="number" step="0.01" min="0" class="form-input" id="goalCurrent" inputmode="decimal" value="${d.valorAtual}"></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label class="form-label">Data Limite</label><input type="date" class="form-input" id="goalDate" value="${d.dataLimite}"></div>
                    <div class="form-group"><label class="form-label">Cor</label><input type="color" class="form-input" id="goalColor" value="${d.cor || '#6c5ce7'}" style="height:40px;padding:4px;"></div>
                </div>`;
            App.ui.openModal(isEdit ? 'Editar Meta' : 'Nova Meta', body, `<button class="btn btn-ghost" onclick="App.ui.closeModal()">Cancelar</button><button class="btn btn-primary" id="btnSaveGoal">Salvar</button>`);
            document.getElementById('btnSaveGoal').onclick = () => {
                const nome = sanitizeInput(document.getElementById('goalName').value), valorAlvo = parseFloat(document.getElementById('goalTarget').value), valorAtual = parseFloat(document.getElementById('goalCurrent').value) || 0, dataLimite = document.getElementById('goalDate').value, cor = document.getElementById('goalColor').value;
                if (!nome || !valorAlvo || valorAlvo <= 0) { App.ui.toast('Preencha nome e valor alvo.', 'error'); return; }
                if (isEdit) { const i = App.state.goals.findIndex(x => x.id === d.id); if (i !== -1) App.state.goals[i] = { ...App.state.goals[i], nome, valorAlvo, valorAtual, dataLimite, cor }; }
                else App.state.goals.push({ id: generateId(), nome, valorAlvo, valorAtual, dataLimite, cor });
                App.saveData(); App.ui.closeModal(); App.ui.toast('Meta salva!', 'success'); this.refresh();
            };
        },
        addDeposit(id) {
            const g = App.state.goals.find(x => x.id === id); if (!g) return;
            App.ui.openModal(`Guardar na meta: ${sanitizeInput(g.nome)}`, `<div class="form-group"><label class="form-label">Valor a guardar (R$)</label><input type="number" step="0.01" min="0.01" class="form-input quick-input-money" id="depVal" inputmode="decimal" placeholder="0,00"></div>`, `<button class="btn btn-ghost" onclick="App.ui.closeModal()">Cancelar</button><button class="btn btn-success" id="btnConfirmDep">Guardar</button>`);
            document.getElementById('btnConfirmDep').onclick = () => {
                const v = parseFloat(document.getElementById('depVal').value);
                if (!v || v <= 0) { App.ui.toast('Informe um valor válido.', 'error'); return; }
                g.valorAtual = (g.valorAtual || 0) + v;
                App.saveData(); App.ui.closeModal(); App.ui.toast(`${formatCurrencyPlain(v, true)} guardado!`, 'success'); this.refresh();
            };
        },
        delete(id) { App.ui.confirm('Excluir esta meta?', () => { App.state.goals = App.state.goals.filter(g => g.id !== id); App.saveData(); this.refresh(); }); },
        refresh() {
            const grid = document.getElementById('goalsGrid');
            if (App.state.goals.length === 0) { grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;"><i class="fas fa-bullseye"></i><p>Nenhuma meta criada ainda.</p></div>'; return; }
            grid.innerHTML = App.state.goals.map(g => {
                const pct = Math.min(100, Math.round((g.valorAtual / g.valorAlvo) * 100));
                const r = 42, circ = 2 * Math.PI * r, off = circ - (pct / 100) * circ;
                return `<div class="card">
                    <div class="flex-between mb-3"><div><h3 style="font-size:var(--font-size-md);">${sanitizeInput(g.nome)}</h3><small class="text-muted">${g.dataLimite ? 'Prazo: ' + formatDateBR(g.dataLimite) : 'Sem prazo'}</small></div><button class="btn btn-ghost btn-sm" onclick="App.goals.delete('${g.id}')"><i class="fas fa-trash"></i></button></div>
                    <div class="circular-progress mb-3"><svg width="100" height="100"><circle class="progress-bg" cx="50" cy="50" r="${r}"></circle><circle class="progress-fill" cx="50" cy="50" r="${r}" stroke="${g.cor || '#6c5ce7'}" stroke-dasharray="${circ}" stroke-dashoffset="${off}"></circle></svg><strong class="font-mono mt-2">${pct}%</strong></div>
                    <div class="flex-between mb-3" style="font-size:var(--font-size-sm);"><span class="font-mono">${formatCurrency(g.valorAtual)}</span><span class="text-muted font-mono">${formatCurrency(g.valorAlvo)}</span></div>
                    <div style="display:flex;gap:8px;"><button class="btn btn-success btn-sm w-full" onclick="App.goals.addDeposit('${g.id}')"><i class="fas fa-plus"></i> Guardar</button><button class="btn btn-secondary btn-sm" onclick="App.goals.openModal(App.state.goals.find(x=>x.id==='${g.id}'))"><i class="fas fa-edit"></i></button></div>
                </div>`;
            }).join('');
        }
    },

    /* ============================================================
       CARTÕES DE CRÉDITO + PAGAMENTO DE FATURA
       ============================================================ */
    cards: {
        openModal(card = null) {
            const isEdit = !!card, d = card || { id: '', nome: '', bandeira: 'Mastercard', limite: '', fechamento: 15, vencimento: 22, cor: '#6c5ce7' };
            const body = `
                <div class="form-row">
                    <div class="form-group"><label class="form-label">Nome do Cartão *</label><input type="text" class="form-input" id="cardName" value="${escapeAttr(d.nome)}" placeholder="Ex: Nubank, Inter"></div>
                    <div class="form-group"><label class="form-label">Bandeira</label><select class="form-select" id="cardBrand">${['Mastercard', 'Visa', 'Elo', 'Amex', 'Hipercard', 'Outro'].map(b => `<option ${d.bandeira === b ? 'selected' : ''}>${b}</option>`).join('')}</select></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label class="form-label">Limite (R$) *</label><input type="number" step="0.01" min="1" class="form-input" id="cardLimit" value="${d.limite}"></div>
                    <div class="form-group"><label class="form-label">Dia Fechamento</label><input type="number" min="1" max="31" class="form-input" id="cardClose" value="${d.fechamento}"></div>
                    <div class="form-group"><label class="form-label">Dia Vencimento</label><input type="number" min="1" max="31" class="form-input" id="cardDue" value="${d.vencimento}"></div>
                </div>
                <div class="form-group"><label class="form-label">Cor</label><input type="color" class="form-input" id="cardColor" value="${d.cor || '#6c5ce7'}" style="height:40px;padding:4px;"></div>`;
            App.ui.openModal(isEdit ? 'Editar Cartão' : 'Novo Cartão', body, `<button class="btn btn-ghost" onclick="App.ui.closeModal()">Cancelar</button><button class="btn btn-primary" id="btnSaveCard">Salvar</button>`);
            document.getElementById('btnSaveCard').onclick = () => {
                const nome = sanitizeInput(document.getElementById('cardName').value), bandeira = document.getElementById('cardBrand').value, limite = parseFloat(document.getElementById('cardLimit').value), fechamento = parseInt(document.getElementById('cardClose').value) || 15, vencimento = parseInt(document.getElementById('cardDue').value) || 22, cor = document.getElementById('cardColor').value;
                if (!nome || !limite || limite <= 0) { App.ui.toast('Preencha nome e limite.', 'error'); return; }
                if (isEdit) { const i = App.state.cards.findIndex(x => x.id === d.id); if (i !== -1) App.state.cards[i] = { ...App.state.cards[i], nome, bandeira, limite, fechamento, vencimento, cor }; }
                else App.state.cards.push({ id: generateId(), nome, bandeira, limite, fechamento, vencimento, cor });
                App.saveData(); App.ui.closeModal(); App.ui.toast('Cartão salvo!', 'success'); this.refresh();
            };
        },

        openPayInvoiceModal(cardId) {
            const card = (App.state.cards || []).find(c => c.id === cardId);
            if (!card) return;

            const openBalance = getCardUsedLimit(card);
            const currentInv = getCardCurrentInvoice(card);
            const defaultAmount = currentInv > 0 ? currentInv : openBalance;
            const accounts = AccountService.getAccounts().filter(a => !AccountService.isInvestmentAccount(a));
            const selectableAccounts = accounts.length ? accounts : AccountService.getAccounts();

            const body = `
                <div class="op-total-banner" style="margin-top:0;">
                    <div>
                        <div class="text-xs text-muted">FATURA EM ABERTO · ${sanitizeInput(card.nome).toUpperCase()}</div>
                        <div class="op-total-value amount-negative">${formatCurrency(openBalance)}</div>
                    </div>
                    <div class="text-right">
                        <div class="text-xs text-muted">FATURA ATUAL</div>
                        <strong class="font-mono">${formatCurrency(currentInv)}</strong>
                    </div>
                </div>
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Valor a Pagar (R$) *</label>
                        <input type="number" step="0.01" min="0.01" class="form-input quick-input-money" id="payInvAmount" inputmode="decimal" value="${defaultAmount > 0 ? defaultAmount.toFixed(2) : ''}" placeholder="0,00">
                    </div>
                    <div class="form-group">
                        <label class="form-label">Data do Pagamento *</label>
                        <input type="date" class="form-input" id="payInvDate" value="${getTodayISO()}">
                    </div>
                </div>
                <div class="form-group">
                    <label class="form-label">Pagar saindo de qual conta? *</label>
                    <select class="form-select" id="payInvAccount">
                        ${selectableAccounts.map(acc => {
                            const bal = AccountService.getAccountBalance(acc);
                            return `<option value="${escapeAttr(acc)}">${sanitizeInput(acc)} (Saldo: ${formatCurrencyPlain(bal, true)})</option>`;
                        }).join('')}
                    </select>
                    <small class="form-hint">O valor será abatido do saldo da conta escolhida e reduzirá a fatura em aberto sem duplicar gastos.</small>
                </div>`;

            App.ui.openModal(
                `Pagar Fatura · ${sanitizeInput(card.nome)}`,
                body,
                `<button class="btn btn-ghost" onclick="App.ui.closeModal()">Cancelar</button><button class="btn btn-success" id="btnConfirmPayInvoice"><i class="fas fa-check"></i> Confirmar Pagamento</button>`
            );

            document.getElementById('btnConfirmPayInvoice').onclick = () => {
                const amount = parseFloat(document.getElementById('payInvAmount').value);
                const date = document.getElementById('payInvDate').value;
                const sourceAccount = document.getElementById('payInvAccount').value;

                if (!amount || amount <= 0 || !date || !sourceAccount) {
                    App.ui.toast('Preencha valor, data e conta de origem.', 'error');
                    return;
                }

                const invMonth = getInvoiceMonth(date, card);
                App.state.transactions.push({
                    id: generateId(),
                    data: date,
                    valor: Math.round(amount * 100) / 100,
                    tipo: 'saida',
                    categoria: 'Pagamento de Fatura',
                    conta: sourceAccount,
                    cardId: null,
                    paidCardId: card.id,
                    paidCardName: card.nome,
                    invoiceMonth: invMonth,
                    isInvoicePayment: true,
                    descricao: `Pagamento Fatura ${card.nome}`,
                    recorrente: false,
                    parcelas: 1,
                    parcelaAtual: 1
                });

                App.saveData();
                App.ui.closeModal();
                App.ui.toast(`Fatura de ${card.nome} (${formatCurrencyPlain(amount, true)}) paga via ${sourceAccount}!`, 'success');
                this.refresh();
            };
        },

        delete(id) { App.ui.confirm('Excluir este cartão?', () => { App.state.cards = App.state.cards.filter(c => c.id !== id); App.saveData(); this.refresh(); }); },
        refresh() {
            const grid = document.getElementById('cardsGrid');
            const sub = document.getElementById('cardsSubtitle');
            const totalOpen = getTotalOpenInvoices();
            if (sub) {
                sub.innerHTML = `Gerencie limites, fechamento, vencimento e faturas · Total em aberto: <strong class="amount-negative">${formatCurrency(totalOpen)}</strong>`;
            }
            if (App.state.cards.length === 0) {
                grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;"><i class="fas fa-credit-card"></i><p>Nenhum cartão cadastrado.</p></div>';
                App.charts.renderCardEvolution();
                return;
            }
            grid.innerHTML = App.state.cards.map(c => {
                const used = getCardUsedLimit(c), avail = Math.max(0, c.limite - used), pct = Math.min(100, Math.round((used / c.limite) * 100)), curInv = getCardCurrentInvoice(c);
                return `<div class="card" style="border-top:4px solid ${c.cor || '#6c5ce7'};">
                    <div class="flex-between mb-3"><div><h3 style="font-size:var(--font-size-md);">${sanitizeInput(c.nome)}</h3><small class="text-muted">${sanitizeInput(c.bandeira)} · Fecha dia ${c.fechamento} · Vence dia ${c.vencimento}</small></div><div><button class="btn btn-ghost btn-sm" onclick="App.cards.openModal(App.state.cards.find(x=>x.id==='${c.id}'))"><i class="fas fa-edit"></i></button><button class="btn btn-ghost btn-sm" onclick="App.cards.delete('${c.id}')"><i class="fas fa-trash"></i></button></div></div>
                    <div class="flex-between mb-2" style="font-size:var(--font-size-xs);"><span class="text-muted">Fatura Atual</span><strong class="font-mono amount-negative">${formatCurrency(curInv)}</strong></div>
                    <div class="flex-between mb-2" style="font-size:var(--font-size-xs);"><span class="text-muted">Em Aberto</span><strong class="font-mono amount-negative">${formatCurrency(used)}</strong></div>
                    <div class="flex-between mb-2" style="font-size:var(--font-size-xs);"><span class="text-muted">Disponível</span><strong class="font-mono amount-positive">${formatCurrency(avail)}</strong></div>
                    <div class="progress-bar-container"><div class="progress-bar-fill ${pct > 85 ? 'danger' : (pct > 60 ? 'warning' : 'safe')}" style="width:${pct}%"></div></div>
                    <div class="flex-between mt-2" style="font-size:0.72rem;"><span class="text-muted">${pct}% usado</span><span class="font-mono">Limite: ${formatCurrency(c.limite)}</span></div>
                    <div class="mt-3">
                        <button type="button" class="btn btn-success btn-sm w-full" onclick="App.cards.openPayInvoiceModal('${c.id}')" ${used <= 0 ? 'disabled style="opacity:0.55;cursor:not-allowed;"' : ''}>
                            <i class="fas fa-money-check-dollar"></i> Pagar Fatura
                        </button>
                    </div>
                </div>`;
            }).join('');
            App.charts.renderCardEvolution();
        }
    },

    /* ============================================================
       RELATÓRIOS
       ============================================================ */
    reports: {
        refresh() {
            const out = document.getElementById('reportOutput');
            if (out && out.style.display !== 'none') this.generateMonthlyReport();
        },
        exportCSV() {
            const h = ['Data', 'Tipo', 'Categoria', 'Descricao', 'Conta', 'Conta_Destino', 'Valor'];
            const rows = App.state.transactions.map(t => [t.data, t.tipo, `"${(t.categoria || '').replace(/"/g, '""')}"`, `"${(t.descricao || '').replace(/"/g, '""')}"`, `"${(t.conta || '').replace(/"/g, '""')}"`, `"${(t.contaDestino || '').replace(/"/g, '""')}"`, t.valor].join(','));
            const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + [h.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' }));
            a.download = `financepro_${getTodayISO()}.csv`; a.click();
            App.ui.toast('CSV exportado!', 'success');
        },
        exportJSON() {
            App.state.lastBackupDate = new Date().toISOString();
            App.saveData();
            App.backupReminder.render();
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([JSON.stringify({ ...App.state, exportedAt: new Date().toISOString() }, null, 2)], { type: 'application/json' }));
            a.download = `financepro_backup_${getTodayISO()}.json`; a.click();
            App.ui.toast('Backup JSON exportado!', 'success');
        },
        generateMonthlyReport() {
            const mt = App.metrics.getMonthlyTransactions(), e = App.metrics.totalEntradas(mt), s = App.metrics.totalSaidas(mt), ag = PositionEngine.calculateAggregates(App.portfolio.getPositions());
            const freeCash = AccountService.getTotalCashBalance();
            const openInvoices = getTotalOpenInvoices();
            const now = new Date();
            const txt = `RESUMO FINANCEIRO - ${getMonthName(now.getMonth()).toUpperCase()}/${now.getFullYear()}\n==========================================\nReceitas no mês:      ${formatCurrencyPlain(e, true)}\nDespesas no mês:      ${formatCurrencyPlain(s, true)}\nSaldo líquido do mês: ${formatCurrencyPlain(e - s, true)}\nSaldo livre em contas:${formatCurrencyPlain(freeCash, true)}\nFaturas em aberto:    ${formatCurrencyPlain(openInvoices, true)}\nCarteira investida:   ${formatCurrencyPlain(ag.totalMarket, true)} (${ag.totalReturn >= 0 ? '+' : ''}${formatPercent(ag.totalReturn)})\nProventos acumulados: ${formatCurrencyPlain(ag.totalDividends, true)}\nPatrimônio estimado:  ${formatCurrencyPlain(App.metrics.patrimonioTotal(), true)}`;
            document.getElementById('reportContent').textContent = txt;
            document.getElementById('reportOutput').style.display = 'block';
        }
    },

    /* ============================================================
       CONFIGURAÇÕES (INCLUINDO GERENCIADOR DE CATEGORIAS E CONTAS)
       ============================================================ */
    settings: {
        _activeCatTab: 'saida',

        setCategoryTab(tipo) {
            this._activeCatTab = tipo === 'entrada' ? 'entrada' : 'saida';
            document.querySelectorAll('#settingsCatTypeToggle .seg-btn').forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-cat-type') === this._activeCatTab);
            });
            this.renderCategoriesManager();
        },

        addAccount(e) {
            if (e) e.preventDefault();
            const inp = document.getElementById('newAccountName');
            const name = sanitizeInput(inp?.value || '');
            if (!name) { App.ui.toast('Digite o nome da conta.', 'error'); return; }
            if (!Array.isArray(App.state.accounts)) App.state.accounts = getDefaultAccountsClone();
            const exists = App.state.accounts.some(a => a.toLowerCase() === name.toLowerCase());
            if (exists) { App.ui.toast('Essa conta já existe.', 'warning'); return; }
            App.state.accounts.push(name);
            App.saveData();
            if (inp) inp.value = '';
            App.ui.toast(`Conta "${name}" adicionada!`, 'success');
            this.renderAccountsManager();
        },

        removeAccount(name) {
            if (!Array.isArray(App.state.accounts)) return;
            if (App.state.accounts.length <= 1) {
                App.ui.toast('É necessário manter pelo menos uma conta.', 'warning');
                return;
            }
            App.state.accounts = App.state.accounts.filter(a => a !== name);
            App.saveData();
            App.ui.toast(`Conta "${name}" removida.`, 'info');
            this.renderAccountsManager();
        },

        addCategory(e) {
            if (e) e.preventDefault();
            const inp = document.getElementById('newCategoryName');
            const catName = sanitizeInput(inp?.value || '');
            if (!catName) { App.ui.toast('Digite o nome da categoria.', 'error'); return; }
            if (!App.state.categories) App.state.categories = getDefaultCategoriesClone();
            const list = App.state.categories[this._activeCatTab] || [];
            if (list.some(c => c.toLowerCase() === catName.toLowerCase())) {
                App.ui.toast('Essa categoria já existe.', 'warning');
                return;
            }
            list.push(catName);
            App.state.categories[this._activeCatTab] = list;
            App.saveData();
            if (inp) inp.value = '';
            App.ui.toast(`Categoria "${catName}" adicionada!`, 'success');
            this.renderCategoriesManager();
        },

        removeCategory(catName) {
            if (!App.state.categories) return;
            const list = App.state.categories[this._activeCatTab] || [];
            if (list.length <= 1) {
                App.ui.toast('É necessário manter pelo menos uma categoria.', 'warning');
                return;
            }
            App.state.categories[this._activeCatTab] = list.filter(c => c !== catName);
            App.saveData();
            App.ui.toast(`Categoria "${catName}" removida.`, 'info');
            this.renderCategoriesManager();
        },

        renderAccountsManager() {
            const box = document.getElementById('settingsAccountsList');
            if (!box) return;
            const accounts = AccountService.getAccounts();
            box.innerHTML = accounts.map(acc => `
                <span class="manager-item-chip">
                    <i class="fas ${AccountService.getAccountIcon(acc)}" style="color:var(--accent);"></i>
                    <span>${sanitizeInput(acc)}</span>
                    <button type="button" class="manager-remove-btn" onclick="App.settings.removeAccount('${escapeAttr(acc)}')" title="Remover conta" aria-label="Remover ${escapeAttr(acc)}">
                        <i class="fas fa-times"></i>
                    </button>
                </span>`).join('');
        },

        renderCategoriesManager() {
            const box = document.getElementById('settingsCategoriesList');
            if (!box) return;
            const cats = (App.state.categories && App.state.categories[this._activeCatTab]) || DEFAULT_CATEGORIES[this._activeCatTab] || [];
            box.innerHTML = cats.map(cat => `
                <span class="manager-item-chip">
                    <span>${sanitizeInput(cat)}</span>
                    <button type="button" class="manager-remove-btn" onclick="App.settings.removeCategory('${escapeAttr(cat)}')" title="Remover categoria" aria-label="Remover ${escapeAttr(cat)}">
                        <i class="fas fa-times"></i>
                    </button>
                </span>`).join('');
        },

        renderQuickEntrySettings() {
            const qes = App.state.quickEntrySettings || {};
            const accounts = AccountService.getAccounts();
            const cards = App.state.cards || [];
            const expSel = document.getElementById('defaultExpenseAccount');
            const incSel = document.getElementById('defaultIncomeAccount');
            const autoChk = document.getElementById('autoSuggestCategory');

            if (expSel) {
                const accOpts = accounts.map(a => `<option value="acc:${escapeAttr(a)}" ${qes.defaultExpenseAccount === `acc:${a}` ? 'selected' : ''}>${sanitizeInput(a)}</option>`).join('');
                const cardOpts = cards.map(c => `<option value="card:${c.id}" ${qes.defaultExpenseAccount === `card:${c.id}` ? 'selected' : ''}>💳 ${sanitizeInput(c.nome)}</option>`).join('');
                expSel.innerHTML = `<option value="" ${!qes.defaultExpenseAccount ? 'selected' : ''}>Automático (primeira conta)</option>` +
                    (cardOpts ? `<optgroup label="Cartões de Crédito">${cardOpts}</optgroup>` : '') +
                    `<optgroup label="Contas">${accOpts}</optgroup>`;
            }
            if (incSel) {
                const accOpts = accounts.map(a => `<option value="acc:${escapeAttr(a)}" ${qes.defaultIncomeAccount === `acc:${a}` ? 'selected' : ''}>${sanitizeInput(a)}</option>`).join('');
                incSel.innerHTML = `<option value="" ${!qes.defaultIncomeAccount ? 'selected' : ''}>Automático (primeira conta)</option>` +
                    `<optgroup label="Contas">${accOpts}</optgroup>`;
            }
            if (autoChk) autoChk.checked = qes.autoSuggestCategory !== false;
        },

        saveQuickEntrySettings() {
            App.state.quickEntrySettings = {
                defaultExpenseAccount: document.getElementById('defaultExpenseAccount')?.value || '',
                defaultIncomeAccount: document.getElementById('defaultIncomeAccount')?.value || '',
                autoSuggestCategory: document.getElementById('autoSuggestCategory')?.checked !== false
            };
            App.saveData();
            if (App.transactions && typeof App.transactions.initQuickBar === 'function') {
                App.transactions.initQuickBar();
            }
            App.ui.toast('Preferências de Entrada Rápida salvas!', 'success');
        },

        refresh() {
            const ms = App.state.marketSettings || {};
            if (document.getElementById('marketProvider')) document.getElementById('marketProvider').value = 'brapi';
            if (document.getElementById('marketApiKey')) document.getElementById('marketApiKey').value = ms.apiKey || '';
            if (document.getElementById('marketAutoUpdate')) document.getElementById('marketAutoUpdate').checked = ms.autoUpdate !== false;
            if (document.getElementById('marketUpdateInterval')) document.getElementById('marketUpdateInterval').value = ms.updateInterval || 15;
            if (document.getElementById('marketCacheTTL')) document.getElementById('marketCacheTTL').value = ms.cacheTTL || 5;
            const bInfo = document.getElementById('lastBackupInfo');
            if (bInfo) bInfo.textContent = App.state.lastBackupDate ? `Último backup: ${new Date(App.state.lastBackupDate).toLocaleString('pt-BR')}` : 'Nenhum backup realizado ainda.';
            this.renderQuickEntrySettings();
            this.renderAccountsManager();
            this.renderCategoriesManager();
        },
        backup() { App.reports.exportJSON(); this.refresh(); },
        restore(e) {
            const f = e.target.files[0]; if (!f) return;
            const r = new FileReader();
            r.onload = (ev) => {
                try {
                    const d = JSON.parse(ev.target.result);
                    if (!d || typeof d !== 'object') { App.ui.toast('Arquivo inválido.', 'error'); return; }
                    const migrated = migrateState(d);
                    App.state = {
                        ...migrated,
                        currentScreen: 'dashboard',
                        dashboardCustomStart: '',
                        dashboardCustomEnd: ''
                    };
                    MarketService._cache = App.state.marketCache || {};
                    IndexerService._cache = App.state.indexerCache || {};
                    BenchmarkService._cache = App.state.benchmarkCache || {};
                    App.saveData();
                    MarketService.init(App.state.marketSettings);
                    IndexerService.init();
                    App.applyTheme();
                    App.applyPrivacy();
                    App.ui.toast('Backup restaurado com sucesso!', 'success');
                    App.navigate('dashboard');
                } catch (err) { App.ui.toast('Erro ao ler arquivo.', 'error'); }
            };
            r.readAsText(f);
            e.target.value = '';
        },
        exportAll() { App.reports.exportJSON(); },
        confirmReset() {
            App.ui.confirm('Tem certeza que deseja apagar TODOS os dados do sistema?', () => {
                MarketService.stopAutoUpdate();
                StorageManager.remove(CONFIG.STORAGE_KEY);
                StorageManager.remove(CONFIG.STORAGE_KEY + '_backup');
                location.reload();
            });
        },
        saveMarketSettings() {
            App.state.marketSettings = {
                provider: 'brapi',
                apiKey: sanitizeInput(document.getElementById('marketApiKey').value),
                autoUpdate: document.getElementById('marketAutoUpdate').checked,
                updateInterval: Math.max(1, parseInt(document.getElementById('marketUpdateInterval').value) || 15),
                cacheTTL: Math.max(1, parseInt(document.getElementById('marketCacheTTL').value) || 5)
            };
            MarketService._settings = App.state.marketSettings;
            MarketService.startAutoUpdate();
            App.saveData();
            App.ui.toast('Configurações de investimentos salvas!', 'success');
        },
        clearMarketCache() {
            MarketService.clearCache();
            IndexerService.clearCache();
            App.refreshAll();
        }
    }
};

window.App = App;

window.addEventListener('DOMContentLoaded', () => App.init());

window.addEventListener('DOMContentLoaded', () => {
    const syncChartsDetails = () => {
        const det = document.getElementById('mobileChartsDetails');
        if (det && window.innerWidth > 768) det.open = true;
        if (App && typeof App._resizeAllCharts === 'function') {
            setTimeout(() => App._resizeAllCharts(), 60);
        }
    };
    const chartsDet = document.getElementById('mobileChartsDetails');
    if (chartsDet) {
        chartsDet.addEventListener('toggle', () => {
            if (chartsDet.open && App && typeof App._resizeAllCharts === 'function') {
                setTimeout(() => App._resizeAllCharts(), 60);
            }
        });
    }
    const syncViewportHeight = () => {
        const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
        const offsetTop = window.visualViewport ? Math.max(0, Math.round(window.visualViewport.offsetTop)) : 0;
        document.documentElement.style.setProperty('--app-vh', `${Math.round(h)}px`);
        document.documentElement.style.setProperty('--app-vt', `${offsetTop}px`);
    };
    syncViewportHeight();
    window.addEventListener('resize', syncViewportHeight);
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', syncViewportHeight);
        window.visualViewport.addEventListener('scroll', syncViewportHeight);
    }
    syncChartsDetails();
    window.addEventListener('resize', syncChartsDetails);
    if (App && typeof App._applyMobileOverviewOrder === 'function') {
        setTimeout(() => App._applyMobileOverviewOrder(), 50);
    }
});