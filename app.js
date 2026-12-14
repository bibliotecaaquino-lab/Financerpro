/* ============================================================
   FINANCEPRO Versão 5.2.2 - LÓGICA COMPLETA EM ARQUIVO ÚNICO
   ============================================================ */
const CONFIG = {
    APP_NAME: 'FinancePro',
    VERSION: '5.2.2',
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

    data.marketSettings = {
        provider: CONFIG.MARKET.DEFAULT_PROVIDER,
        autoUpdate: true,
        updateInterval: CONFIG.MARKET.AUTO_UPDATE_INTERVAL,
        cacheTTL: CONFIG.MARKET.CACHE_TTL,
        apiKey: '',
        ...(data.marketSettings && typeof data.marketSettings === 'object' ? data.marketSettings : {})
    };
    data.marketSettings.provider = 'brapi';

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
    static save(key, data) {
        try { localStorage.setItem(key, JSON.stringify(data)); return true; }
        catch (e) { console.error('Erro ao salvar:', e); return false; }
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
        try { const raw = localStorage.getItem(key); if (raw) localStorage.setItem(key + '_backup', raw); }
        catch (e) { console.error(e); }
    }
    static remove(key) { localStorage.removeItem(key); }
}

function generateId() { return 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).substr(2, 8); }
function formatDateISO(y, m, d) { return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`; }
function parseDateToISO(date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function getTodayISO() { return parseDateToISO(new Date()); }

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

function formatCurrency(value, maskable = true) {
    if (value === undefined || value === null || isNaN(value)) value = 0;
    const abs = Math.abs(value);
    const formatted = abs.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const txt = value < 0 ? `-R$ ${formatted}` : `R$ ${formatted}`;
    return maskable ? `<span class="secret-money">${txt}</span>` : txt;
}

function formatCurrencyPlain(value) {
    if (value === undefined || value === null || isNaN(value)) return 'R$ 0,00';
    const abs = Math.abs(value);
    const formatted = abs.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return value < 0 ? `-R$ ${formatted}` : `R$ ${formatted}`;
}

function formatCurrencyCompact(value) {
    if (value == null || isNaN(value)) return 'R$ 0';
    if (window.App && App.state && App.state.privacyMode) return '••••';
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
        if (!force && this._cache[cacheKey]) return this._cache[cacheKey].value;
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
        if (price > 0) App.ui.toast(`${ticker}: ${formatCurrencyPlain(price)}`, 'success');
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

const SnapshotService = {
    takeSnapshot() {
        const positions = PositionEngine.calculatePositions(App.state.operations, App.portfolio.getCurrentPrices());
        const ag = PositionEngine.calculateAggregates(positions);
        const equity = Math.round((ag.totalMarket + ag.totalDividends) * 100) / 100;
        const today = getTodayISO();
        const idx = App.state.dailySnapshots.findIndex(s => s.date === today);
        if (idx !== -1) App.state.dailySnapshots[idx].equity = equity;
        else App.state.dailySnapshots.push({ date: today, equity });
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
        indexerCache: {}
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
        StorageManager.save(CONFIG.STORAGE_KEY, {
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
            indexerCache: this.state.indexerCache,
            schemaVersion: CONFIG.SCHEMA_VERSION
        });
        StorageManager.backup(CONFIG.STORAGE_KEY);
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
        openModal(title, bodyHtml, footerHtml = '', size = '') {
            const c = document.getElementById('modalContainer');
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
            document.body.classList.add('modal-open');
            if (window.innerWidth > 768) {
                setTimeout(() => c.querySelector('input:not([type="hidden"]), select, textarea')?.focus(), 80);
            }
        },
        closeModal() {
            const c = document.getElementById('modalContainer');
            if (c) c.innerHTML = '';
            document.body.classList.remove('modal-open');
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
                    : `<span class="${t.tipo === 'entrada' ? 'amount-positive' : 'amount-negative'}">${t.tipo === 'entrada' ? '+' : '-'}${formatCurrency(t.valor)}</span>`;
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
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { color: c.legend, font: { size: 11 } } } } }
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
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { color: c.text, callback: v => formatCurrencyCompact(v) }, grid: { color: c.grid } }, x: { ticks: { color: c.text }, grid: { display: false } } } }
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
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: c.legend } } }, scales: { y: { ticks: { color: c.text, callback: v => formatCurrencyCompact(v) }, grid: { color: c.grid } }, x: { ticks: { color: c.text }, grid: { display: false } } } }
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
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: c.legend, font: { size: 11 } } } }, scales: { y: { stacked: true, beginAtZero: true, ticks: { color: c.text, callback: v => formatCurrencyCompact(v) }, grid: { color: c.grid } }, x: { stacked: true, ticks: { color: c.text }, grid: { display: false } } } }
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
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: c.legend, font: { size: 11 } } } }, scales: { y: { beginAtZero: true, ticks: { color: c.text, callback: v => formatCurrencyCompact(v) }, grid: { color: c.grid } }, x: { ticks: { color: c.text }, grid: { display: false } } } }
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
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: c.legend, font: { size: 11 } } } }, scales: { y: { beginAtZero: true, ticks: { color: c.text, callback: v => formatCurrencyCompact(v) }, grid: { color: c.grid } }, x: { ticks: { color: c.text }, grid: { display: false } } } }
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
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { color: c.text, callback: v => formatCurrencyCompact(v) }, grid: { color: c.grid } }, x: { ticks: { color: c.text }, grid: { display: false } } } }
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

        _buildAccountOnlyOptionsHTML(selectedVal = '') {
            const accounts = AccountService.getAccounts();
            const chosen = accounts.includes(selectedVal) ? selectedVal : accounts[0];
            return accounts.map(a => {
                const bal = AccountService.getAccountBalance(a);
                return `<option value="acc:${escapeAttr(a)}" ${chosen === a ? 'selected' : ''}>${sanitizeInput(a)} (${formatCurrencyPlain(bal)})</option>`;
            }).join('');
        },

        _buildAccountOptionsHTML(selectedVal = 'acc:Conta Corrente') {
            const accounts = AccountService.getAccounts();
            const accOpts = accounts.map(a => `<option value="acc:${escapeAttr(a)}" ${selectedVal === `acc:${a}` ? 'selected' : ''}>${sanitizeInput(a)}</option>`).join('');
            const cardOpts = (App.state.cards || []).map(c => `<option value="card:${c.id}" ${selectedVal === `card:${c.id}` ? 'selected' : ''}>💳 ${sanitizeInput(c.nome)}</option>`).join('');
            return `<optgroup label="Contas">${accOpts}</optgroup>${cardOpts ? `<optgroup label="Cartões de Crédito">${cardOpts}</optgroup>` : ''}`;
        },

        initQuickBar() {
            const dEl = document.getElementById('quickData');
            if (dEl && !dEl.value) dEl.value = getTodayISO();
            this._syncQuickBarFields();
        },

        _syncQuickBarFields() {
            const isTrf = this._quickType === 'transferencia';
            const catField = document.getElementById('quickCategoriaField');
            const contaLbl = document.getElementById('quickContaLabel');
            const contaSel = document.getElementById('quickConta');
            const destField = document.getElementById('quickContaDestinoField');
            const destSel = document.getElementById('quickContaDestino');
            const chipsLabel = document.getElementById('quickChipsLabel');
            const chipsBox = document.getElementById('quickCategoryChips');

            if (catField) catField.style.display = isTrf ? 'none' : '';
            if (destField) destField.style.display = isTrf ? '' : 'none';
            if (contaLbl) contaLbl.textContent = isTrf ? 'Conta de Origem' : 'Conta / Cartão';
            if (chipsLabel) chipsLabel.style.display = isTrf ? 'none' : '';
            if (chipsBox) chipsBox.style.display = isTrf ? 'none' : '';

            const accounts = AccountService.getAccounts();
            if (contaSel) {
                const prev = contaSel.value || `acc:${accounts[0]}`;
                if (isTrf) {
                    const prevAcc = prev.startsWith('acc:') ? prev.substring(4) : accounts[0];
                    contaSel.innerHTML = this._buildAccountOnlyOptionsHTML(prevAcc);
                } else {
                    contaSel.innerHTML = this._buildAccountOptionsHTML(prev);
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
            document.querySelectorAll('#quickTypeToggle .seg-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-type') === tipo));
            this._syncQuickBarFields();
            document.getElementById('quickValor')?.focus();
        },

        renderQuickCategories() {
            const cats = this._getCategories(this._quickType);
            const sel = document.getElementById('quickCategoria');
            const chips = document.getElementById('quickCategoryChips');
            if (sel) {
                const cur = cats.includes(sel.value) ? sel.value : cats[0];
                sel.innerHTML = cats.map(c => `<option value="${escapeAttr(c)}" ${c === cur ? 'selected' : ''}>${sanitizeInput(c)}</option>`).join('');
            }
            if (chips) {
                const activeCat = sel?.value || cats[0];
                chips.innerHTML = cats.slice(0, 6).map(c =>
                    `<button type="button" class="chip-btn ${c === activeCat ? 'active' : ''}" onclick="App.transactions.pickQuickCategory('${escapeAttr(c)}')">${sanitizeInput(c)}</button>`
                ).join('');
            }
        },

        pickQuickCategory(cat) {
            const sel = document.getElementById('quickCategoria');
            if (sel) sel.value = cat;
            this.renderQuickCategories();
            const vEl = document.getElementById('quickValor');
            const descEl = document.getElementById('quickDescricao');
            if (vEl && !vEl.value) vEl.focus();
            else if (descEl) descEl.focus();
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
                App.ui.toast(`Transferência de ${formatCurrencyPlain(valor)} (${contaOrigem} → ${contaDestino}) salva!`, 'success', 2400);
                vEl.value = '';
                descEl.value = '';
                this.refresh();
                vEl.focus();
                return;
            }

            const cats = this._getCategories(this._quickType);
            const categoria = catEl?.value || cats[0];
            const descricao = sanitizeInput(descEl?.value) || categoria;
            const contaRaw = contaEl?.value || `acc:${AccountService.getAccounts()[0]}`;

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
            App.ui.toast(`${this._quickType === 'entrada' ? '+' : '-'}${formatCurrencyPlain(valor)} (${descricao}) anotado!`, 'success', 2200);
            vEl.value = '';
            descEl.value = '';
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
            const isTrf = this._modalTipo === 'transferencia';
            const selAcc = d.cardId ? `card:${d.cardId}` : `acc:${d.conta || accounts[0]}`;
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
                    <div class="form-group"><label class="form-label">Descrição</label><input type="text" class="form-input" id="txDescricao" value="${escapeAttr(d.descricao)}" placeholder="Ex: Supermercado, Salário, Aporte..."></div>
                    <div class="form-group" id="txCategoriaGroup" style="${isTrf ? 'display:none;' : ''}"><label class="form-label">Categoria *</label><select class="form-select" id="txCategoria"></select></div>
                </div>
                <div class="form-group" id="txStandardAccountGroup" style="${isTrf ? 'display:none;' : ''}">
                    <label class="form-label">Conta / Cartão *</label>
                    <select class="form-select" id="txConta" onchange="App.transactions.onAccountChange()">${this._buildAccountOptionsHTML(selAcc)}</select>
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
                <div class="form-row" id="installmentRow" style="${(!isTrf && !this._editingInstallment && d.cardId) ? '' : 'display:none;'}">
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

            const footer = `<button class="btn btn-ghost" onclick="App.ui.closeModal()">Cancelar</button>${isEdit ? `<button class="btn btn-danger" onclick="App.transactions.delete('${d.id}')">Excluir</button>` : ''}<button class="btn btn-primary" id="btnSaveTx">Salvar</button>`;
            App.ui.openModal(isEdit ? 'Editar Anotação' : (isTrf ? 'Nova Transferência' : 'Nova Anotação'), body, footer);
            if (!isTrf) this.updateCategorias(d.categoria);
            document.getElementById('btnSaveTx').onclick = () => this.save(isEdit);
        },

        setModalTipo(tipo) {
            this._modalTipo = tipo;
            document.querySelectorAll('#txModalTypeToggle .seg-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-type') === tipo));
            const isTrf = tipo === 'transferencia';
            const catGrp = document.getElementById('txCategoriaGroup');
            const stdAcc = document.getElementById('txStandardAccountGroup');
            const trfAcc = document.getElementById('txTransferAccountsGroup');
            const instRow = document.getElementById('installmentRow');
            const recGrp = document.getElementById('txRecorrenteGroup');

            if (catGrp) catGrp.style.display = isTrf ? 'none' : '';
            if (stdAcc) stdAcc.style.display = isTrf ? 'none' : '';
            if (trfAcc) trfAcc.style.display = isTrf ? '' : 'none';
            if (recGrp) recGrp.style.display = (isTrf || this._editingInstallment) ? 'none' : '';

            if (!isTrf) {
                this.updateCategorias();
                this.onAccountChange();
            } else if (instRow) {
                instRow.style.display = 'none';
            }
        },

        updateCategorias(selected = '') {
            const sel = document.getElementById('txCategoria');
            if (!sel) return;
            const cats = this._getCategories(this._modalTipo);
            sel.innerHTML = cats.map(c => `<option value="${escapeAttr(c)}" ${c === selected ? 'selected' : ''}>${sanitizeInput(c)}</option>`).join('');
        },

        onAccountChange() {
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
            return `${p}x de ${formatCurrencyPlain(v / p)}`;
        },

        updateInstallmentPreview() {
            const el = document.getElementById('installmentPreview');
            if (el) el.textContent = this._installmentText(document.getElementById('txValor')?.value, document.getElementById('txParcelas')?.value);
        },

        save(isEdit) {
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
                                    const dt = new Date(newBaseDate);
                                    dt.setMonth(dt.getMonth() + ((t.parcelaAtual || 1) - startParcela));
                                    updatedDate = parseDateToISO(dt);
                                }
                                updatedCount++;
                                return {
                                    ...t,
                                    data: updatedDate,
                                    valor,
                                    tipo,
                                    categoria,
                                    conta,
                                    contaOrigem: tipo === 'transferencia' ? contaOrigem : undefined,
                                    contaDestino: tipo === 'transferencia' ? contaDestino : undefined,
                                    cardId,
                                    descricao
                                };
                            }
                            return t;
                        });
                        App.saveData();
                        App.ui.closeModal();
                        App.ui.toast(`${updatedCount} parcela${updatedCount !== 1 ? 's' : ''} atualizada${updatedCount !== 1 ? 's' : ''}!`, 'success');
                        App.refreshAll();
                        return;
                    } else {
                        App.state.transactions[oldIdx] = {
                            ...old,
                            data, valor, tipo, categoria, conta,
                            contaOrigem: tipo === 'transferencia' ? contaOrigem : undefined,
                            contaDestino: tipo === 'transferencia' ? contaDestino : undefined,
                            cardId, descricao
                        };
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
                    const dt = new Date(baseDate);
                    dt.setMonth(dt.getMonth() + i);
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
            App.ui.closeModal();
            App.ui.toast(tipo === 'transferencia' ? 'Transferência salva!' : 'Anotação salva!', 'success');
            App.refreshAll();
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
                            : `<span class="mobile-card-amount ${t.tipo === 'entrada' ? 'amount-positive' : 'amount-negative'}">${t.tipo === 'entrada' ? '+' : '-'}${formatCurrency(t.valor)}</span>`);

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
                        : `<span class="${t.tipo === 'entrada' ? 'amount-positive' : 'amount-negative'}">${t.tipo === 'entrada' ? '+' : '-'}${formatCurrency(t.valor)}</span>`);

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
                <div class="metric-card"><div class="metric-top"><span class="metric-label">Lucro / Prejuízo</span><div class="metric-icon ${ag.totalProfit >= 0 ? 'green' : 'red'}"><i class="fas fa-chart-line"></i></div></div><div class="metric-value ${ag.totalProfit >= 0 ? 'amount-positive' : 'amount-negative'}">${ag.totalProfit >= 0 ? '+' : ''}${formatCurrency(ag.totalProfit)}</div><div class="metric-change ${ag.totalReturn >= 0 ? 'positive' : 'negative'}">${ag.totalReturn >= 0 ? '+' : ''}${formatPercent(ag.totalReturn)}</div></div>
                <div class="metric-card"><div class="metric-top"><span class="metric-label">Proventos Recebidos</span><div class="metric-icon yellow"><i class="fas fa-hand-holding-dollar"></i></div></div><div class="metric-value amount-positive">${formatCurrency(ag.totalDividends)}</div><div class="metric-change">Yield on Cost: ${formatPercent(ag.yieldOnCost)}</div></div>
                <div class="metric-card"><div class="metric-top"><span class="metric-label">Ativos em Alta</span><div class="metric-icon blue"><i class="fas fa-trophy"></i></div></div><div class="metric-value">${ag.winners} / ${ag.totalPositions}</div><div class="metric-change">${ag.losers} em baixa</div></div>`;

            this.renderClassSummary();

            if (this._activeTab === 'carteira') this.renderPortfolio();
            else if (this._activeTab === 'aporte') this.renderSmartContribution();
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
                    const qtdInfo = p.isBond && p.bondInfo ? formatFixedIncomeFriendly(p.bondInfo) : `${p.quantity} un · PM ${formatCurrencyPlain(p.avgPrice)}`;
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
                    <td><span class="${p.profit >= 0 ? 'amount-positive' : 'amount-negative'}">${p.profit >= 0 ? '+' : ''}${formatCurrency(p.profit)}</span><span class="pct-share ${p.profitPercent >= 0 ? 'text-success' : 'text-danger'}">${p.profitPercent >= 0 ? '+' : ''}${formatPercent(p.profitPercent)}</span></td>
                    <td class="text-right" style="white-space:nowrap;">
                        <button class="btn btn-ghost btn-sm" onclick="App.portfolio.openOperationModal({ticker:'${escapeAttr(p.ticker)}',assetType:'${p.assetType}',operationType:'BUY'})" title="Aportar"><i class="fas fa-plus-circle" style="color:var(--success);"></i></button>
                        <button class="btn btn-ghost btn-sm" onclick="App.portfolio.openDividendModal('${escapeAttr(p.ticker)}')" title="Provento"><i class="fas fa-hand-holding-dollar" style="color:var(--warning);"></i></button>
                        <button class="btn btn-ghost btn-sm" onclick="MarketService.refreshSingleTicker('${escapeAttr(p.ticker)}')" title="Atualizar"><i class="fas fa-sync"></i></button>
                    </td>
                </tr>`;
            }).join('');
        },

        /* ---------- APORTE INTELIGENTE (REBALANCEAMENTO POR NOTA 0-10) ---------- */
        setAssetScore(ticker, val) {
            const num = Math.max(0, Math.min(10, parseFloat(val) || 0));
            App.state.assetScores[ticker.toUpperCase()] = num;
            App.saveData();
            this.renderSmartContribution();
        },

        _computeSmartPlan() {
            const positions = this.getPositions();
            const aporte = Math.max(0, parseFloat(document.getElementById('smartContributionAmount')?.value) || 0);
            const currentTotal = positions.reduce((s, p) => s + p.marketValue, 0);
            const futureTotal = currentTotal + aporte;

            const scored = positions.map(p => {
                const rawScore = App.state.assetScores[p.ticker];
                const score = (rawScore !== undefined && !isNaN(rawScore)) ? Math.max(0, Math.min(10, parseFloat(rawScore))) : 5;
                return { ...p, score };
            });

            const sumScores = scored.reduce((s, x) => s + x.score, 0);
            const rows = scored.map(x => {
                const idealPct = sumScores > 0 ? (x.score / sumScores) * 100 : (scored.length > 0 ? 100 / scored.length : 0);
                const currentPct = currentTotal > 0 ? (x.marketValue / currentTotal) * 100 : 0;
                const idealValueAfter = futureTotal * (idealPct / 100);
                const deficit = Math.max(0, idealValueAfter - x.marketValue);
                return { ...x, idealPct, currentPct, diffPct: currentPct - idealPct, deficit, suggestedBuy: 0 };
            });

            const totalDeficit = rows.reduce((s, r) => s + r.deficit, 0);
            if (aporte > 0) {
                if (totalDeficit > 0) {
                    let allocated = 0;
                    rows.forEach((r, idx) => {
                        if (idx === rows.length - 1) r.suggestedBuy = Math.max(0, Math.round((aporte - allocated) * 100) / 100);
                        else {
                            const part = Math.round(aporte * (r.deficit / totalDeficit) * 100) / 100;
                            r.suggestedBuy = part;
                            allocated += part;
                        }
                    });
                } else if (rows.length > 0) {
                    let allocated = 0;
                    rows.forEach((r, idx) => {
                        if (idx === rows.length - 1) r.suggestedBuy = Math.max(0, Math.round((aporte - allocated) * 100) / 100);
                        else {
                            const part = Math.round(aporte * (r.idealPct / 100) * 100) / 100;
                            r.suggestedBuy = part;
                            allocated += part;
                        }
                    });
                }
            }

            return { rows, aporte, currentTotal, futureTotal, sumScores };
        },

        renderSmartContribution() {
            const { rows, aporte, currentTotal, futureTotal, sumScores } = this._computeSmartPlan();
            const sumBox = document.getElementById('smartContributionSummary');
            const tb = document.getElementById('smartContributionBody');
            if (!tb) return;

            if (rows.length === 0) {
                if (sumBox) sumBox.innerHTML = '';
                tb.innerHTML = '<tr><td colspan="7"><div class="empty-state"><p>Adicione ativos na carteira para usar o Aporte Inteligente.</p></div></td></tr>';
                return;
            }

            if (sumBox) {
                sumBox.innerHTML = `
                    <div class="flex-between" style="background:var(--bg-input);padding:12px 16px;border-radius:var(--radius-md);flex-wrap:wrap;">
                        <div><span class="text-muted text-xs">CARTEIRA ATUAL</span><br><strong class="font-mono">${formatCurrency(currentTotal)}</strong></div>
                        <div><span class="text-muted text-xs">NOVO APORTE</span><br><strong class="font-mono text-accent">+${formatCurrency(aporte)}</strong></div>
                        <div><span class="text-muted text-xs">TOTAL APÓS APORTE</span><br><strong class="font-mono">${formatCurrency(futureTotal)}</strong></div>
                        <div><span class="text-muted text-xs">SOMA DAS NOTAS</span><br><strong class="font-mono">${sumScores.toFixed(1)} pts</strong></div>
                    </div>`;
            }

            const mSmart = document.getElementById('smartContributionMobileList');
            if (mSmart) {
                mSmart.innerHTML = rows.map(r => {
                    const meta = getAssetMeta(r.assetType);
                    return `<div class="mobile-inv-card">
                        <div class="mobile-card-row-top">
                            <div class="mobile-card-title">${sanitizeInput(r.ticker)} <span class="asset-class-tag" style="background:${meta.bg};color:${meta.color};">${meta.label}</span></div>
                            <div class="mobile-card-amount amount-positive">${r.suggestedBuy > 0 ? '+' + formatCurrency(r.suggestedBuy) : formatCurrency(0)}</div>
                        </div>
                        <div class="mobile-card-row-bottom">
                            <div class="mobile-card-meta">
                                <span>Ideal ${formatPercent(r.idealPct)} · Atual ${formatPercent(r.currentPct)}</span>
                            </div>
                            <div class="mobile-card-actions">
                                <label style="font-size:0.7rem;color:var(--text-muted);">Nota:</label>
                                <input type="number" min="0" max="10" step="0.5" class="score-input" inputmode="decimal" style="width:58px;padding:4px 6px;" value="${r.score}" onchange="App.portfolio.setAssetScore('${escapeAttr(r.ticker)}', this.value)">
                            </div>
                        </div>
                    </div>`;
                }).join('');
            }
            tb.innerHTML = rows.map(r => {
                const meta = getAssetMeta(r.assetType);
                const statusBadge = r.diffPct < -2
                    ? `<span class="badge badge-success">Abaixo (${formatPercent(r.diffPct)})</span>`
                    : (r.diffPct > 2
                        ? `<span class="badge badge-warning">Acima (+${formatPercent(r.diffPct)})</span>`
                        : `<span class="badge badge-info">Equilibrado</span>`);

                return `<tr>
                    <td><strong>${sanitizeInput(r.ticker)}</strong><span class="asset-class-tag" style="background:${meta.bg};color:${meta.color};">${meta.label}</span><span class="pct-share">Saldo: ${formatCurrency(r.marketValue)}</span></td>
                    <td><input type="number" min="0" max="10" step="0.5" class="score-input" inputmode="decimal" value="${r.score}" onchange="App.portfolio.setAssetScore('${escapeAttr(r.ticker)}', this.value)"></td>
                    <td><strong class="font-mono">${formatPercent(r.idealPct)}</strong></td>
                    <td><span class="font-mono">${formatPercent(r.currentPct)}</span></td>
                    <td>
                        <div class="alloc-compare-bar">
                            <div class="alloc-mini-track" title="Atual: ${formatPercent(r.currentPct)}"><div class="alloc-mini-fill" style="width:${Math.min(100, r.currentPct)}%;background:${meta.color};"></div></div>
                            <div class="alloc-mini-track" title="Ideal: ${formatPercent(r.idealPct)}"><div class="alloc-mini-fill" style="width:${Math.min(100, r.idealPct)}%;background:var(--accent);opacity:0.45;"></div></div>
                        </div>
                    </td>
                    <td>${statusBadge}</td>
                    <td class="text-right"><strong class="amount-positive">${r.suggestedBuy > 0 ? '+' + formatCurrency(r.suggestedBuy) : formatCurrency(0)}</strong></td>
                </tr>`;
            }).join('');
        },

        applySmartContribution() {
            const { rows } = this._computeSmartPlan();
            const toBuy = rows.filter(r => r.suggestedBuy >= 0.01);
            if (toBuy.length === 0) { App.ui.toast('Informe um valor de aporte maior que zero.', 'warning'); return; }
            const today = getTodayISO();
            toBuy.forEach(r => {
                const unitPrice = r.currentPrice > 0 ? r.currentPrice : (r.avgPrice > 0 ? r.avgPrice : 1);
                const qty = Math.round((r.suggestedBuy / unitPrice) * 10000) / 10000;
                App.state.operations.push({
                    id: generateId(), ticker: r.ticker, assetType: r.assetType, operationType: 'BUY',
                    date: today, quantity: qty, unitPrice, fees: 0, taxes: 0, notes: 'Aporte Inteligente',
                    fixedIncome: r.isBond ? r.bondInfo : undefined
                });
            });
            App.saveData();
            SnapshotService.takeSnapshot();
            App.ui.toast(`Aporte aplicado em ${toBuy.length} ativo${toBuy.length !== 1 ? 's' : ''}!`, 'success');
            this.switchTab('carteira');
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
            if (divs.length === 0) {
                tb.innerHTML = '<tr><td colspan="5"><div class="empty-state"><i class="fas fa-coins"></i><p>Nenhum provento registrado.</p></div></td></tr>';
                return;
            }
            tb.innerHTML = divs.map(d => `<tr>
                <td>${formatDateBR(d.date)}</td>
                <td><strong>${sanitizeInput(d.ticker)}</strong></td>
                <td>${sanitizeInput(d.notes || 'Provento')}</td>
                <td class="text-right amount-positive">+${formatCurrency(d.value)}</td>
                <td><button class="btn btn-ghost btn-sm" onclick="App.portfolio.deleteDividend('${d.id}')" title="Excluir"><i class="fas fa-trash"></i></button></td>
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

        renderHistory() {
            const hist = SnapshotService.getHistory(365);
            App.charts.destroy('history');
            const canvas = toggleChartEmpty('chartHistory', hist.length === 0, 'Sem snapshots');
            if (canvas) {
                const c = App.charts._axisColors();
                App.charts.instances.history = new Chart(canvas.getContext('2d'), {
                    type: 'line',
                    data: { labels: hist.map(h => formatDateBR(h.date)), datasets: [{ label: 'Patrimônio (R$)', data: hist.map(h => h.equity), borderColor: '#6c5ce7', backgroundColor: 'rgba(108,92,231,0.12)', fill: true, tension: 0.3, pointRadius: 2 }] },
                    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { ticks: { color: c.text, callback: v => formatCurrencyCompact(v) }, grid: { color: c.grid } }, x: { ticks: { color: c.text, maxTicksLimit: 8 }, grid: { display: false } } } }
                });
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
                                <button type="button" class="btn btn-ghost btn-sm" onclick="App.portfolio.deleteOperation('${op.id}')" title="Excluir"><i class="fas fa-trash"></i></button>
                            </div>
                        </div>
                    </div>`;
                }).join('');
            }
            tb.innerHTML = ops.map(op => {
                const om = getOperationMeta(op.operationType), am = getAssetMeta(op.assetType);
                const tot = op.operationType === 'DIVIDEND' ? (op.value || 0) : ((op.quantity || 0) * (op.unitPrice || 0) + (op.fees || 0) + (op.taxes || 0));
                return `<tr><td>${formatDateBR(op.date)}</td><td><strong>${sanitizeInput(op.ticker)}</strong></td><td><span class="asset-class-tag" style="background:${am.bg};color:${am.color};">${am.label}</span></td><td><span class="badge ${om.badge}">${om.label}</span></td><td>${op.quantity || '—'}</td><td>${op.unitPrice ? formatCurrency(op.unitPrice) : '—'}</td><td><strong>${formatCurrency(tot)}</strong></td><td><button class="btn btn-ghost btn-sm" onclick="App.portfolio.deleteOperation('${op.id}')"><i class="fas fa-trash"></i></button></td></tr>`;
            }).join('');
        },

        openOperationModal(defaults = {}) {
            this._modalAssetType = ASSET_TYPES.includes(defaults.assetType) ? defaults.assetType : 'STOCK';
            this._modalOpType = defaults.operationType || 'BUY';
            const fi = defaults.fixedIncome || {};
            const fiParsed = getFixedIncomeModeFromData(fi);
            this._modalFiMode = fiParsed.mode;
            const meta = getAssetMeta(this._modalAssetType);
            const cachedPrice = defaults.ticker ? MarketService.getCachedPrice(defaults.ticker) : '';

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
                        <input type="number" step="0.01" min="0" class="form-input" id="opPrice" inputmode="decimal" value="${defaults.unitPrice || cachedPrice || ''}" placeholder="0,00" oninput="App.portfolio.updateOpTotalPreview()">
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
                <details class="advanced-details">
                    <summary><i class="fas fa-sliders"></i> Taxas, corretagem e observações (opcional)</summary>
                    <div class="form-row">
                        <div class="form-group"><label class="form-label">Corretagem / Taxas (R$)</label><input type="number" step="0.01" min="0" class="form-input" id="opFees" inputmode="decimal" value="${defaults.fees || 0}" oninput="App.portfolio.updateOpTotalPreview()"></div>
                        <div class="form-group"><label class="form-label">IR / Outros (R$)</label><input type="number" step="0.01" min="0" class="form-input" id="opTaxes" inputmode="decimal" value="${defaults.taxes || 0}" oninput="App.portfolio.updateOpTotalPreview()"></div>
                    </div>
                    <div class="form-group" style="margin-bottom:0;"><label class="form-label">Observações</label><input type="text" class="form-input" id="opNotes" value="${escapeAttr(defaults.notes || '')}" placeholder="Ex: Corretora, estratégia..."></div>
                </details>`;

            App.ui.openModal('Novo Lançamento de Investimento', body, `<button class="btn btn-ghost" onclick="App.ui.closeModal()">Cancelar</button><button class="btn btn-primary" id="btnSaveOp">Salvar Lançamento</button>`, 'lg');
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
                App.ui.toast(`Cotação de ${raw}: ${formatCurrencyPlain(price)}`, 'success');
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
            el.textContent = formatCurrencyPlain(qty * prc + fees + taxes);
        },

        async saveOperation() {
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

            let fixedIncome = undefined;
            if (assetType === 'BOND') {
                const mode = document.getElementById('opFiMode')?.value || 'cdi_pct';
                const rate = document.getElementById('opFiRate')?.value ?? 100;
                const maturityDate = document.getElementById('opFiMaturity')?.value || '';
                fixedIncome = buildFixedIncomeFromMode(mode, rate, maturityDate, '252');
            }

            App.state.operations.push({ id: generateId(), ticker, assetType, operationType, date, quantity, unitPrice, fees, taxes, notes, fixedIncome });

            if (assetType !== 'BOND' && unitPrice > 0 && !MarketService.getCachedPrice(ticker)) {
                MarketService._cache[ticker] = { price: unitPrice, timestamp: Date.now() };
                App.state.marketCache = MarketService._cache;
            }

            App.saveData();
            App.ui.closeModal();
            SnapshotService.takeSnapshot();
            App.ui.toast('Lançamento salvo!', 'success');
            this.refresh();

            if (assetType === 'BOND' && fixedIncome && fixedIncome.indexer !== 'FIXO') {
                IndexerService.getAccumulatedFactor(fixedIncome.indexer, date, getTodayISO(), fixedIncome, true).then(() => { SnapshotService.takeSnapshot(); App.refreshAll(); });
            } else if (assetType !== 'BOND' && navigator.onLine) {
                MarketService.fetchPrice(ticker, true).then(p => { if (p > 0) { SnapshotService.takeSnapshot(); App.refreshAll(); } });
            }
        },

        deleteOperation(id) {
            App.ui.confirm('Excluir este lançamento?', () => {
                const op = App.state.operations.find(o => o.id === id);
                if (op && op.dividendId) App.state.dividends = App.state.dividends.filter(d => d.id !== op.dividendId);
                App.state.operations = App.state.operations.filter(o => o.id !== id);
                App.saveData();
                SnapshotService.takeSnapshot();
                App.ui.toast('Lançamento excluído.', 'success');
                this.refresh();
            });
        },

        openDividendModal(preTicker = '') {
            const tickers = this.getTickers();
            const body = `
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Ativo *</label>
                        <input type="text" list="dividendTickerList" class="form-input" id="divTicker" value="${escapeAttr(preTicker)}" placeholder="Ex: MXRF11, PETR4" style="text-transform:uppercase;">
                        <datalist id="dividendTickerList">${tickers.map(t => `<option value="${t}">`).join('')}</datalist>
                    </div>
                    <div class="form-group"><label class="form-label">Valor Recebido (R$) *</label><input type="number" step="0.01" min="0.01" class="form-input quick-input-money" id="divValue" inputmode="decimal" placeholder="0,00"></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label class="form-label">Data *</label><input type="date" class="form-input" id="divDate" value="${getTodayISO()}"></div>
                    <div class="form-group"><label class="form-label">Tipo / Observação</label><input type="text" class="form-input" id="divNotes" placeholder="Ex: Rendimento FII, Dividendo, JCP"></div>
                </div>`;
            App.ui.openModal('Anotar Provento', body, `<button class="btn btn-ghost" onclick="App.ui.closeModal()">Cancelar</button><button class="btn btn-primary" id="btnSaveDiv">Salvar Provento</button>`);
            document.getElementById('btnSaveDiv').onclick = () => {
                const ticker = sanitizeInput(document.getElementById('divTicker').value).toUpperCase();
                const value = parseFloat(document.getElementById('divValue').value);
                const date = document.getElementById('divDate').value;
                const notes = sanitizeInput(document.getElementById('divNotes').value) || 'Provento';
                if (!ticker || !value || value <= 0 || !date) { App.ui.toast('Preencha ativo, valor e data.', 'error'); return; }
                const divId = generateId();
                App.state.dividends.push({ id: divId, ticker, date, value, notes });
                const match = App.state.operations.find(o => o.ticker && o.ticker.toUpperCase() === ticker);
                App.state.operations.push({ id: generateId(), dividendId: divId, ticker, assetType: match ? match.assetType : 'STOCK', operationType: 'DIVIDEND', date, quantity: 0, unitPrice: 0, fees: 0, taxes: 0, notes, value });
                App.saveData();
                App.ui.closeModal();
                SnapshotService.takeSnapshot();
                App.ui.toast('Provento registrado!', 'success');
                this.refresh();
            };
        },

        deleteDividend(id) {
            App.ui.confirm('Excluir este provento?', () => {
                App.state.dividends = App.state.dividends.filter(d => d.id !== id);
                App.state.operations = App.state.operations.filter(o => o.dividendId !== id);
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
                        if (file.name.endsWith('.json') || txt.startsWith('{')) {
                            const parsed = JSON.parse(txt);
                            if (Array.isArray(parsed.operations)) {
                                parsed.operations.forEach(op => {
                                    if (op.ticker && op.date) App.state.operations.push({ ...op, id: generateId() });
                                });
                            }
                            if (Array.isArray(parsed.dividends)) {
                                parsed.dividends.forEach(dv => {
                                    if (dv.ticker && dv.date && dv.value) App.state.dividends.push({ ...dv, id: generateId() });
                                });
                            }
                            if (parsed.assetScores && typeof parsed.assetScores === 'object') {
                                App.state.assetScores = { ...App.state.assetScores, ...parsed.assetScores };
                            }
                            App.saveData();
                            SnapshotService.takeSnapshot();
                            App.ui.toast('Carteira JSON importada!', 'success');
                            App.refreshAll();
                            return;
                        }
                        const lines = txt.split(/\r?\n/).filter(Boolean);
                        let count = 0;
                        lines.forEach((line, idx) => {
                            if (idx === 0 && /data|ticker|ativo/i.test(line)) return;
                            const parts = line.split(/[;,]/).map(s => s.trim().replace(/^"|"$/g, ''));
                            if (parts.length < 2) return;
                            const date = parts[0], ticker = (parts[1] || '').toUpperCase();
                            const assetType = ASSET_TYPES.includes((parts[2] || '').toUpperCase()) ? parts[2].toUpperCase() : 'STOCK';
                            const operationType = ['BUY', 'SELL', 'DIVIDEND', 'BONUS', 'SPLIT', 'REVERSE_SPLIT'].includes((parts[3] || '').toUpperCase()) ? parts[3].toUpperCase() : 'BUY';
                            const quantity = parseFloat(parts[4]) || 0, unitPrice = parseFloat(parts[5]) || 0;
                            if (!ticker || !date) return;
                            App.state.operations.push({ id: generateId(), ticker, assetType, operationType, date, quantity, unitPrice, fees: 0, taxes: 0, notes: parts[8] || 'Importado' });
                            count++;
                        });
                        App.saveData(); SnapshotService.takeSnapshot();
                        App.ui.toast(`${count} lançamento${count !== 1 ? 's' : ''} importado${count !== 1 ? 's' : ''}!`, 'success');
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
                App.saveData(); App.ui.closeModal(); App.ui.toast(`${formatCurrencyPlain(v)} guardado!`, 'success'); this.refresh();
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
                            return `<option value="${escapeAttr(acc)}">${sanitizeInput(acc)} (Saldo: ${formatCurrencyPlain(bal)})</option>`;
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
                App.ui.toast(`Fatura de ${card.nome} (${formatCurrencyPlain(amount)}) paga via ${sourceAccount}!`, 'success');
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
        refresh() {},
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
            const txt = `RESUMO FINANCEIRO - ${getMonthName(now.getMonth()).toUpperCase()}/${now.getFullYear()}\n==========================================\nReceitas no mês:      ${formatCurrencyPlain(e)}\nDespesas no mês:      ${formatCurrencyPlain(s)}\nSaldo líquido do mês: ${formatCurrencyPlain(e - s)}\nSaldo livre em contas:${formatCurrencyPlain(freeCash)}\nFaturas em aberto:    ${formatCurrencyPlain(openInvoices)}\nCarteira investida:   ${formatCurrencyPlain(ag.totalMarket)} (${ag.totalReturn >= 0 ? '+' : ''}${formatPercent(ag.totalReturn)})\nProventos acumulados: ${formatCurrencyPlain(ag.totalDividends)}\nPatrimônio estimado:  ${formatCurrencyPlain(App.metrics.patrimonioTotal())}`;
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

        refresh() {
            const ms = App.state.marketSettings || {};
            if (document.getElementById('marketProvider')) document.getElementById('marketProvider').value = 'brapi';
            if (document.getElementById('marketApiKey')) document.getElementById('marketApiKey').value = ms.apiKey || '';
            if (document.getElementById('marketAutoUpdate')) document.getElementById('marketAutoUpdate').checked = ms.autoUpdate !== false;
            if (document.getElementById('marketUpdateInterval')) document.getElementById('marketUpdateInterval').value = ms.updateInterval || 15;
            if (document.getElementById('marketCacheTTL')) document.getElementById('marketCacheTTL').value = ms.cacheTTL || 5;
            const bInfo = document.getElementById('lastBackupInfo');
            if (bInfo) bInfo.textContent = App.state.lastBackupDate ? `Último backup: ${new Date(App.state.lastBackupDate).toLocaleString('pt-BR')}` : 'Nenhum backup realizado ainda.';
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
                    Object.assign(App.state, migrated);
                    App.saveData();
                    MarketService.init(App.state.marketSettings);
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
        document.documentElement.style.setProperty('--app-vh', `${Math.round(h)}px`);
    };
    syncViewportHeight();
    window.addEventListener('resize', syncViewportHeight);
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', syncViewportHeight);
    }
    syncChartsDetails();
    window.addEventListener('resize', syncChartsDetails);
    if (App && typeof App._applyMobileOverviewOrder === 'function') {
        setTimeout(() => App._applyMobileOverviewOrder(), 50);
    }
});
