import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { GoogleGenAI } from '@google/genai';
import { initializeApp as initAdminApp, getApps } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const ALLOWED_EMAILS = new Set([
  'ederlcs@hotmail.com',
  'elaine.rsn@hotmail.com',
  'rafa-cnunes@hotmail.com',
  'ribeiro.fabio.1988@gmail.com',
]);

// Load public Firebase config to verify ID tokens against the right project
const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
let firebaseProjectId = process.env.GOOGLE_CLOUD_PROJECT || '';
if (fs.existsSync(firebaseConfigPath)) {
  try {
    const rawConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));
    if (typeof rawConfig.projectId === 'string' && rawConfig.projectId.trim()) {
      firebaseProjectId = rawConfig.projectId.trim();
    }
  } catch (err) {
    console.error('Erro ao ler firebase-applet-config.json:', err);
  }
}

const adminApp = getApps().length > 0
  ? getApps()[0]
  : initAdminApp(firebaseProjectId ? { projectId: firebaseProjectId } : undefined);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

interface ChatTurn {
  role: 'user' | 'model';
  text: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeHistory(raw: unknown): ChatTurn[] {
  if (!Array.isArray(raw)) return [];
  const turns: ChatTurn[] = [];
  for (const item of raw.slice(-10)) {
    if (!isPlainObject(item)) continue;
    const role = item.role === 'user' || item.role === 'model' ? item.role : null;
    const text = typeof item.text === 'string' ? item.text.trim().slice(0, 4000) : '';
    if (role && text) {
      turns.push({ role, text });
    }
  }
  return turns;
}

function toSafeNumber(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : fallback;
}

function toSafeString(value: unknown, maxLen = 120): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

function sanitizeSnapshot(raw: unknown) {
  const src = isPlainObject(raw) ? raw : {};

  const flowMonthly = Array.isArray(src.flowMonthly)
    ? src.flowMonthly.slice(0, 36).map((item) => {
        const obj = isPlainObject(item) ? item : {};
        return {
          month: toSafeString(obj.month, 10),
          expected: toSafeNumber(obj.expected),
          collected: toSafeNumber(obj.collected),
          gap: toSafeNumber(obj.gap),
        };
      })
    : [];

  const cumulative = Array.isArray(src.cumulative)
    ? src.cumulative.slice(0, 36).map((item) => {
        const obj = isPlainObject(item) ? item : {};
        return {
          month: toSafeString(obj.month, 10),
          receitaPrevistaAcumulada: toSafeNumber(obj.receitaPrevistaAcumulada),
          caixaRecebidoAcumulado: toSafeNumber(obj.caixaRecebidoAcumulado),
          custoSitioAcumulado: toSafeNumber(obj.custoSitioAcumulado),
        };
      })
    : [];

  const siteInstallments = Array.isArray(src.siteInstallments)
    ? src.siteInstallments.slice(0, 40).map((item) => {
        const obj = isPlainObject(item) ? item : {};
        return {
          parcela: toSafeNumber(obj.parcela),
          dueDate: toSafeString(obj.dueDate, 12),
          amount: toSafeNumber(obj.amount),
          isPaid: Boolean(obj.isPaid),
        };
      })
    : [];

  const ageCategories = Array.isArray(src.ageCategories)
    ? src.ageCategories.slice(0, 10).map((item) => {
        const obj = isPlainObject(item) ? item : {};
        return {
          name: toSafeString(obj.name, 30),
          count: toSafeNumber(obj.count),
          revenue: toSafeNumber(obj.revenue),
        };
      })
    : [];

  const eventCategories = Array.isArray(src.eventCategories)
    ? src.eventCategories.slice(0, 15).map((item) => {
        const obj = isPlainObject(item) ? item : {};
        return {
          category: toSafeString(obj.category, 40),
          netCash: toSafeNumber(obj.netCash),
        };
      })
    : [];

  return {
    dataReferencia: toSafeString(src.dataReferencia, 20),
    diasRestantes: toSafeNumber(src.diasRestantes),
    totalInscritos: toSafeNumber(src.totalInscritos),
    totalTitulares: toSafeNumber(src.totalTitulares),
    totalDependentes: toSafeNumber(src.totalDependentes),
    quitadosCount: toSafeNumber(src.quitadosCount),
    emDiaCount: toSafeNumber(src.emDiaCount),
    emAtrasoCount: toSafeNumber(src.emAtrasoCount),
    isentosCount: toSafeNumber(src.isentosCount),
    parcelasVencidasQtd: toSafeNumber(src.parcelasVencidasQtd),
    totalEmAtraso: toSafeNumber(src.totalEmAtraso),
    arrecadadoParcelas: toSafeNumber(src.arrecadadoParcelas),
    previstoParcelas: toSafeNumber(src.previstoParcelas),
    eventosLiquido: toSafeNumber(src.eventosLiquido),
    rendimentosLiquido: toSafeNumber(src.rendimentosLiquido),
    saidasLiquido: toSafeNumber(src.saidasLiquido),
    totalArrecadado: toSafeNumber(src.totalArrecadado),
    metaTotalProjetada: toSafeNumber(src.metaTotalProjetada),
    saldoAReceberParcelas: toSafeNumber(src.saldoAReceberParcelas),
    progressoMetaPercent: toSafeNumber(src.progressoMetaPercent),
    sitioTotal: toSafeNumber(src.sitioTotal),
    sitioPago: toSafeNumber(src.sitioPago),
    sitioPendente: toSafeNumber(src.sitioPendente),
    sitioPagoPercent: toSafeNumber(src.sitioPagoPercent),
    saldoProjetadoFinal: toSafeNumber(src.saldoProjetadoFinal),
    caixaLivreAtual: toSafeNumber(src.caixaLivreAtual),
    passageirosOnibus: toSafeNumber(src.passageirosOnibus),
    passageirosCarro: toSafeNumber(src.passageirosCarro),
    capacidadePorOnibus: toSafeNumber(src.capacidadePorOnibus, 46),
    onibusNecessarios: toSafeNumber(src.onibusNecessarios),
    ocupacaoOnibusPercent: toSafeNumber(src.ocupacaoOnibusPercent),
    vagasLivresOnibus: toSafeNumber(src.vagasLivresOnibus),
    pendenciasProximos7DiasQtd: toSafeNumber(src.pendenciasProximos7DiasQtd),
    pendenciasProximos7DiasValor: toSafeNumber(src.pendenciasProximos7DiasValor),
    proximoVencimentoSitio: isPlainObject(src.proximoVencimentoSitio)
      ? {
          parcela: toSafeNumber(src.proximoVencimentoSitio.parcela),
          dueDate: toSafeString(src.proximoVencimentoSitio.dueDate, 12),
          amount: toSafeNumber(src.proximoVencimentoSitio.amount),
        }
      : null,
    ageCategories,
    eventCategories,
    flowMonthly,
    cumulative,
    siteInstallments,
  };
}

function buildSystemInstruction(snapshotJson: string): string {
  return [
    'Você é o **Repolhinho**, o assistente inteligente de acompanhamento financeiro e estratégico do **Acampa Central 2028**.',
    'Seu papel é ajudar a liderança do acampamento (que pode não ser especialista em finanças) a entender com clareza, carinho e objetividade a saúde financeira, os riscos de fluxo de caixa, a adimplência e a logística dos ônibus.',
    '',
    'Regras obrigatórias:',
    '- **SEMPRE** comece toda análise ou resposta com a frase exata **Meu Chapa!** na primeira linha (antes de qualquer título ou explicação).',
    '- Responda sempre em **português do Brasil**, com tom acolhedor, leve e prático — claro até para leigos.',
    '- Use **exclusivamente** os números consolidados fornecidos abaixo. Nunca invente valores, nomes ou dados que não estejam no snapshot.',
    '- Quando o usuário pedir simulações (ex.: "e se 15% atrasarem?"), faça as contas explicitamente com base nos dados reais e avise que se trata de uma simulação.',
    '- Se o usuário pedir um texto/resumo **sem valores financeiros (R$)** para apresentar aos irmãos, respeite isso à risca e use apenas porcentagens, quantidades e datas.',
    '- Os dados recebidos são **anonimizados** (sem nomes, RGs ou telefones). Se perguntarem quem especificamente está atrasado, explique com simpatia que, por privacidade, você só analisa os números consolidados e oriente a checar a lista individual na aba **Acampers**.',
    '- Estruture respostas em Markdown limpo (títulos curtos com `##`, listas com `- ` e destaques com `**negrito**`). Evite tabelas complexas.',
    '- Seja objetivo: vá direto ao ponto com insights acionáveis.',
    '',
    'Dados consolidados atuais do Acampa Central 2028 (em JSON):',
    snapshotJson,
  ].join('\n');
}

function extractUpstreamError(err: unknown): { status: number; message: string } {
  const anyErr = err as { status?: number; message?: string; code?: number };
  const rawMessage = anyErr?.message || 'Erro ao consultar o Repolhinho.';
  const status = typeof anyErr?.status === 'number' && anyErr.status >= 400 && anyErr.status < 600
    ? anyErr.status
    : typeof anyErr?.code === 'number' && anyErr.code >= 400 && anyErr.code < 600
      ? anyErr.code
      : 500;

  if (rawMessage.includes('API_KEY_INVALID') || status === 403 || rawMessage.includes('PERMISSION_DENIED')) {
    return {
      status: status === 403 ? 403 : 400,
      message: 'A chave de API do Repolhinho não está configurada ou válida. Verifique em Settings > Secrets.',
    };
  }
  if (status === 429 || rawMessage.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'O Repolhinho atingiu o limite temporário de uso. Aguarde alguns instantes e tente novamente.',
    };
  }
  return {
    status,
    message: 'Não foi possível obter a análise do Repolhinho agora. Tente novamente em instantes.',
  };
}

async function verifyAdminAuth(req: Request, res: Response): Promise<boolean> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sessão não autenticada. Faça login novamente.' });
    return false;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Token de autenticação ausente.' });
    return false;
  }

  try {
    const decoded = await getAdminAuth(adminApp).verifyIdToken(token);
    const email = (decoded.email || '').toLowerCase();
    if (!email || !ALLOWED_EMAILS.has(email)) {
      res.status(403).json({ error: 'Sua conta não tem permissão para acessar o Repolhinho.' });
      return false;
    }
    return true;
  } catch (err) {
    console.error('Falha ao validar token Firebase:', err instanceof Error ? err.message : err);
    res.status(401).json({ error: 'Sessão expirada ou inválida. Entre novamente no aplicativo.' });
    return false;
  }
}

type CreateModelParams = {
  model: string;
  input: Parameters<typeof ai.interactions.create>[0]['input'];
  system_instruction: string;
  generation_config?: { thinking_level?: 'minimal' | 'low' | 'medium' | 'high' };
  store?: boolean;
};

async function callGeminiWithRetry(params: CreateModelParams) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await ai.interactions.create({ ...params, stream: false });
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number })?.status;
      if (status && status < 500 && status !== 429) {
        throw err;
      }
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
    }
  }
  throw lastError;
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));
app.use('/api', (err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err && typeof err === 'object') {
    const status = (err as { status?: number; statusCode?: number }).status
      || (err as { statusCode?: number }).statusCode;
    if (status === 413) {
      res.status(413).json({ error: 'Os dados enviados para análise ficaram grandes demais.' });
      return;
    }
    if (status === 400) {
      res.status(400).json({ error: 'Formato de requisição inválido.' });
      return;
    }
  }
  next(err);
});

app.post('/api/repolhinho', async (req: Request, res: Response) => {
  const authorized = await verifyAdminAuth(req, res);
  if (!authorized) return;

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'A chave de API não foi encontrada no servidor. Verifique a configuração em Settings > Secrets.',
    });
    return;
  }

  const body = isPlainObject(req.body) ? req.body : {};
  const mode = body.mode === 'diagnostic' ? 'diagnostic' : body.mode === 'chat' ? 'chat' : null;
  if (!mode) {
    res.status(400).json({ error: 'Modo de análise inválido.' });
    return;
  }

  const snapshot = sanitizeSnapshot(body.snapshot);
  const snapshotJson = JSON.stringify(snapshot);
  const systemInstruction = buildSystemInstruction(snapshotJson);

  try {
    if (mode === 'diagnostic') {
      const prompt = [
        'Faça um **diagnóstico executivo automático completo** da saúde financeira e operacional do Acampa Central 2028 com base nos dados atuais.',
        'Organize exatamente nestas 4 seções curtas e claras:',
        '## Status Geral',
        'Comece classificando como **Saudável**, **Atenção** ou **Crítico** e explique em 2 frases diretas.',
        '## O que está indo bem',
        'Traga 2 a 4 pontos positivos com números reais e porcentagens.',
        '## Pontos de atenção e riscos',
        'Analise inadimplência, caixa livre atual vs. próximo vencimento do sítio, meses de aperto no fluxo de caixa (principalmente reta final até 01/2028) e margem para extras como ônibus.',
        '## Próximas ações recomendadas',
        'Liste 3 a 4 ações práticas e prioritárias para os próximos dias.',
      ].join('\n');

      const interaction = await callGeminiWithRetry({
        model: 'gemini-helium',
        input: prompt,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const rawAnswer = interaction.output_text?.trim();
      if (!rawAnswer) {
        res.status(502).json({ error: 'O Repolhinho não retornou uma análise. Tente novamente.' });
        return;
      }

      const answer = /^meu\s+chapa!/i.test(rawAnswer) ? rawAnswer : `Meu Chapa!\n\n${rawAnswer}`;
      res.json({ answer });
      return;
    }

    // Chat mode
    const question = typeof body.question === 'string' ? body.question.trim().slice(0, 1500) : '';
    if (!question) {
      res.status(400).json({ error: 'Digite uma pergunta para o Repolhinho.' });
      return;
    }

    const history = sanitizeHistory(body.history);
    const input = history.length > 0
      ? [
          ...history.map((turn) => ({
            type: turn.role === 'user' ? ('user_input' as const) : ('model_output' as const),
            content: [{ type: 'text' as const, text: turn.text }],
          })),
          { type: 'user_input' as const, content: [{ type: 'text' as const, text: question }] },
        ]
      : question;

    const interaction = await callGeminiWithRetry({
      model: 'gemini-helium',
      input,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const rawAnswer = interaction.output_text?.trim();
    if (!rawAnswer) {
      res.status(502).json({ error: 'O Repolhinho não conseguiu responder agora. Tente reformular a pergunta.' });
      return;
    }

    const answer = /^meu\s+chapa!/i.test(rawAnswer) ? rawAnswer : `Meu Chapa!\n\n${rawAnswer}`;
    res.json({ answer });
  } catch (err) {
    console.error('Erro na rota /api/repolhinho:', err instanceof Error ? err.message : err);
    const { status, message } = extractUpstreamError(err);
    res.status(status).json({ error: message });
  }
});

async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });

    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const startMarker = 'const transport = normalizeModuleRunnerTransport(';
        const endMarker = 'let willUnload = false;';
        const startIdx = result.code.indexOf(startMarker);
        const endIdx = result.code.indexOf(endMarker);
        const code =
          startIdx !== -1 && endIdx > startIdx
            ? result.code.slice(0, startIdx) +
              'const transport = normalizeModuleRunnerTransport({ connect() {}, disconnect() {}, send() {} });\n' +
              result.code.slice(endIdx)
            : result.code;
        res.set('Cache-Control', 'no-store').type('application/javascript').send(code);
      } catch {
        next();
      }
    });

    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`Acampa Central server running on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Falha ao iniciar o servidor:', err);
  process.exit(1);
});
