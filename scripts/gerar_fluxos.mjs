// Escreve fluxos/*.json, no formato que o n8n importa, e o desenho de cada um em docs/.
// Rode depois de mudar um fluxo aqui.
import { mkdirSync, writeFileSync } from "node:fs";

const URL_BASE = "={{ $env.URL_SERVICOS }}";
const pasta = new URL("../fluxos/", import.meta.url);

const no = (nome, tipo, versao, x, y, parameters, extra = {}) => ({
  id: nome.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-"),
  name: nome,
  type: `n8n-nodes-base.${tipo}`,
  typeVersion: versao,
  position: [x, y],
  parameters,
  ...extra,
});

const webhook = (nome, caminho, x, y) =>
  no(nome, "webhook", 2, x, y, { httpMethod: "POST", path: caminho, responseMode: "onReceived", options: {} }, { webhookId: caminho });

// Toda chamada externa tenta 3 vezes antes de desistir.
const http = (nome, x, y, method, caminho, corpo) =>
  no(
    nome,
    "httpRequest",
    4.2,
    x,
    y,
    {
      method,
      url: `${URL_BASE}${caminho}`,
      ...(corpo && { sendBody: true, specifyBody: "json", jsonBody: `={{ JSON.stringify(${corpo}) }}` }),
      options: { timeout: 10000 },
    },
    { retryOnFail: true, maxTries: 3, waitBetweenTries: 1000 },
  );

const codigo = (nome, x, y, js) => no(nome, "code", 2, x, y, { mode: "runOnceForAllItems", jsCode: js.trim() });

const condicao = (esquerda, direita) => ({
  options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
  conditions: [{ id: String(direita), leftValue: esquerda, rightValue: direita, operator: { type: "string", operation: "equals" } }],
  combinator: "and",
});

const se = (nome, x, y, esquerda, direita) => no(nome, "if", 2.2, x, y, { conditions: condicao(esquerda, direita), options: {} });

const nota = (x, y, largura, altura, texto) =>
  no(`Nota ${x}`, "stickyNote", 1, x, y, { content: texto, width: largura, height: altura });

const CORES = { webhook: "#7c3aed", scheduleTrigger: "#7c3aed", if: "#0891b2", switch: "#0891b2", code: "#ea580c", wait: "#ca8a04", httpRequest: "#3b4cf0" };

function desenhar(nodes, ligacoes) {
  const L = 184;
  const A = 48;
  const blocos = nodes.filter((n) => !n.type.endsWith("stickyNote"));
  const minX = Math.min(...blocos.map((n) => n.position[0])) - 20;
  const minY = Math.min(...blocos.map((n) => n.position[1])) - 20;
  const w = Math.max(...blocos.map((n) => n.position[0])) + L + 20 - minX;
  const h = Math.max(...blocos.map((n) => n.position[1])) + A + 20 - minY;
  const onde = Object.fromEntries(blocos.map((n) => [n.name, n.position]));
  const linhas = ligacoes.map(([de, para]) => {
    const [x1, y1] = [onde[de][0] + L, onde[de][1] + A / 2];
    const [x2, y2] = [onde[para][0], onde[para][1] + A / 2];
    if (x2 < x1) {
      const y = (y1 + y2) / 2;
      return `<path d="M${x1} ${y1}h14V${y - 40}H${x2 - 14}V${y2}h14"/>`;
    }
    const meio = (x1 + x2) / 2;
    return `<path d="M${x1} ${y1}C${meio} ${y1} ${meio} ${y2} ${x2} ${y2}"/>`;
  });
  const caixas = blocos.map((n) => {
    const [x, y] = n.position;
    const cor = CORES[n.type.split(".")[1]];
    return `<rect x="${x}" y="${y}" width="${L}" height="${A}" rx="10" fill="#fff" stroke="#cbd5e1"/><rect x="${x}" y="${y + 12}" width="4" height="${A - 24}" rx="2" fill="${cor}"/><text x="${x + 16}" y="${y + 29}">${n.name}</text>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${w} ${h}" width="${w}" height="${h}" font-family="Segoe UI, Arial, sans-serif" font-size="15" fill="#0f172a"><rect x="${minX}" y="${minY}" width="${w}" height="${h}" fill="#f8fafc"/><g fill="none" stroke="#94a3b8" stroke-width="2">${linhas.join("")}</g>${caixas.join("")}</svg>\n`;
}

function salvar(arquivo, id, name, nodes, ligacoes) {
  const connections = {};
  for (const [de, para, saida = 0] of ligacoes) {
    const saidas = ((connections[de] ??= { main: [] }).main);
    while (saidas.length <= saida) saidas.push([]);
    saidas[saida].push({ node: para, type: "main", index: 0 });
  }
  const fluxo = { id, name, nodes, connections, active: false, settings: { executionOrder: "v1", timezone: "America/Sao_Paulo" }, pinData: {} };
  writeFileSync(new URL(arquivo, pasta), JSON.stringify(fluxo, null, 2) + "\n");
  writeFileSync(new URL(`../docs/${arquivo.replace(".json", ".svg")}`, pasta), desenhar(nodes, ligacoes));
}

mkdirSync(new URL("../docs/", pasta), { recursive: true });
mkdirSync(pasta, { recursive: true });

// 1. Vendas -------------------------------------------------------------------

const contato = "/contatos/{{ encodeURIComponent($('Ler aviso').item.json.email) }}";
const mensagem = (texto) => `{ para: $('Ler aviso').item.json.email, canal: 'whatsapp', texto: ${texto} }`;
const nome = "$('Ler aviso').item.json.nome";

salvar(
  "1-vendas-recuperacao.json",
  "vendasRecuperacao",
  "1. Vendas: recuperação de carrinho e pagamento",
  [
    nota(-40, -260, 560, 180, "## Vendas\nRecebe os avisos da plataforma de pagamento, atualiza o CRM e fala com o cliente. O carrinho abandonado espera uma hora e **confere o CRM de novo** antes do lembrete."),
    webhook("Aviso do pagamento", "pagamento", 0, 0),
    codigo("Ler aviso", 220, 0, `
const tipos = ['carrinho_abandonado', 'compra_aprovada', 'pagamento_recusado', 'compra_cancelada'];
return $input.all().map(({ json }) => {
  const { id, tipo, nome, email } = json.body ?? {};
  if (!id || !email || !tipos.includes(tipo)) {
    throw new Error('aviso inválido: precisa de id, email e um tipo conhecido');
  }
  return { json: { id: String(id), tipo, nome: nome || 'cliente', email: String(email).trim().toLowerCase() } };
});`),
    http("Registrar aviso", 440, 0, "POST", "/eventos", "{ id: 'pagamento-' + $json.id }"),
    no("Aviso novo?", "if", 2.2, 660, 0, {
      conditions: {
        options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
        conditions: [{ id: "novo", leftValue: "={{ $json.novo }}", rightValue: true, operator: { type: "boolean", operation: "true", singleValue: true } }],
        combinator: "and",
      },
      options: {},
    }),
    http("Buscar no CRM", 880, 0, "GET", contato),
    no("Que aviso é?", "switch", 3.2, 0, 300, {
      rules: {
        values: ["carrinho_abandonado", "compra_aprovada", "pagamento_recusado", "compra_cancelada"].map((tipo) => ({
          conditions: condicao("={{ $('Ler aviso').item.json.tipo }}", tipo),
          renameOutput: true,
          outputKey: tipo,
        })),
      },
      options: {},
    }),
    se("Já comprou?", 240, 140, "={{ $json.etapa ?? '' }}", "cliente"),
    http("CRM: carrinho aberto", 460, 140, "PUT", contato, `{ nome: ${nome}, etapa: 'carrinho_aberto' }`),
    no("Esperar uma hora", "wait", 1.1, 680, 140, { resume: "timeInterval", amount: "={{ Number($env.ESPERA_CARRINHO_SEGUNDOS) }}", unit: "seconds" }, { webhookId: "espera-carrinho" }),
    http("Conferir CRM de novo", 900, 140, "GET", contato),
    se("Ainda em aberto?", 1120, 140, "={{ $json.etapa ?? '' }}", "carrinho_aberto"),
    http("Lembrete de carrinho", 1340, 140, "POST", "/mensagens", mensagem(`'Oi, ' + ${nome} + '! Seu carrinho ainda está guardado. Posso ajudar com alguma dúvida?'`)),
    http("CRM: cliente", 240, 260, "PUT", contato, `{ nome: ${nome}, etapa: 'cliente' }`),
    http("Enviar acesso", 460, 260, "POST", "/mensagens", mensagem(`'Oi, ' + ${nome} + '! Sua compra foi aprovada. Este é o seu acesso ao curso.'`)),
    http("CRM: recusado", 240, 360, "PUT", contato, `{ nome: ${nome}, etapa: 'pagamento_recusado' }`),
    http("Oferecer outra forma", 460, 360, "POST", "/mensagens", mensagem(`'Oi, ' + ${nome} + '. O pagamento não passou. Quer tentar outro cartão ou Pix?'`)),
    http("CRM: cancelado", 240, 460, "PUT", contato, `{ nome: ${nome}, etapa: 'cancelado' }`),
    http("Perguntar o motivo", 460, 460, "POST", "/mensagens", mensagem(`'Oi, ' + ${nome} + '. Seu cancelamento foi feito. Pode contar o motivo?'`)),
  ],
  [
    ["Aviso do pagamento", "Ler aviso"],
    ["Ler aviso", "Registrar aviso"],
    ["Registrar aviso", "Aviso novo?"],
    ["Aviso novo?", "Buscar no CRM"],
    ["Buscar no CRM", "Que aviso é?"],
    ["Que aviso é?", "Já comprou?", 0],
    ["Que aviso é?", "CRM: cliente", 1],
    ["Que aviso é?", "CRM: recusado", 2],
    ["Que aviso é?", "CRM: cancelado", 3],
    ["Já comprou?", "CRM: carrinho aberto", 1],
    ["CRM: carrinho aberto", "Esperar uma hora"],
    ["Esperar uma hora", "Conferir CRM de novo"],
    ["Conferir CRM de novo", "Ainda em aberto?"],
    ["Ainda em aberto?", "Lembrete de carrinho", 0],
    ["CRM: cliente", "Enviar acesso"],
    ["CRM: recusado", "Oferecer outra forma"],
    ["CRM: cancelado", "Perguntar o motivo"],
  ],
);

// 2. CRM ----------------------------------------------------------------------

const lead = "$('Pontuar lead').item.json";
const contatoLead = `/contatos/{{ encodeURIComponent(${lead}.email) }}`;

salvar(
  "2-crm-qualificacao.json",
  "crmQualificacao",
  "2. CRM: qualificação de leads",
  [
    nota(-40, -240, 560, 160, "## CRM\nLimpa o cadastro do formulário, dá uma nota ao lead e decide: lead quente vai para o vendedor na hora, os outros recebem conteúdo."),
    webhook("Formulário do site", "lead", 0, 0),
    codigo("Pontuar lead", 220, 0, `
const PONTOS_CARGO = { diretoria: 30, gerencia: 20, analista: 10 };
const PONTOS_ORIGEM = { indicacao: 25, busca: 15, evento: 15, anuncio: 5 };
const GRATUITOS = ['gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com', 'yahoo.com.br'];

return $input.all().map(({ json }) => {
  const f = json.body ?? {};
  const email = String(f.email ?? '').trim().toLowerCase();
  if (!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(email)) throw new Error('lead sem e-mail válido');

  const motivos = [];
  let nota = 0;
  const somar = (pontos, motivo) => { if (pontos) { nota += pontos; motivos.push(motivo + ' +' + pontos); } };
  somar(PONTOS_CARGO[f.cargo] ?? 0, 'cargo');
  somar(PONTOS_ORIGEM[f.origem] ?? 0, 'origem');
  somar(GRATUITOS.includes(email.split('@')[1]) ? 0 : 15, 'e-mail da empresa');
  somar(f.pediu_contato === true ? 30 : 0, 'pediu contato');

  return { json: {
    email,
    nome: String(f.nome ?? '').trim() || 'sem nome',
    telefone: String(f.telefone ?? '').replace(/\\D/g, ''),
    origem: f.origem ?? 'desconhecida',
    nota,
    motivos,
    temperatura: nota >= 60 ? 'quente' : nota >= 30 ? 'morno' : 'frio',
  } };
});`),
    http("Buscar no CRM", 440, 0, "GET", contatoLead),
    se("Já é cliente?", 660, 0, "={{ $json.etapa ?? '' }}", "cliente"),
    http("Avisar o CS", 900, -120, "POST", "/mensagens", `{ para: 'time-cs', canal: 'chat', texto: ${lead}.nome + ' já é cliente e preencheu o formulário de novo.' }`),
    http("Salvar lead", 900, 80, "PUT", contatoLead, `{ nome: ${lead}.nome, telefone: ${lead}.telefone, origem: ${lead}.origem, nota: ${lead}.nota, etapa: 'lead_' + ${lead}.temperatura }`),
    se("Lead quente?", 1120, 80, `={{ ${lead}.temperatura }}`, "quente"),
    http("Avisar o vendedor", 1360, -20, "POST", "/mensagens", `{ para: 'time-vendas', canal: 'chat', texto: 'Lead quente (' + ${lead}.nota + '): ' + ${lead}.nome + '. ' + ${lead}.motivos.join(', ') }`),
    http("Enviar conteúdo", 1360, 180, "POST", "/mensagens", `{ para: ${lead}.email, canal: 'email', texto: 'Oi, ' + ${lead}.nome + '! Separamos uma aula grátis para você começar.' }`),
  ],
  [
    ["Formulário do site", "Pontuar lead"],
    ["Pontuar lead", "Buscar no CRM"],
    ["Buscar no CRM", "Já é cliente?"],
    ["Já é cliente?", "Avisar o CS", 0],
    ["Já é cliente?", "Salvar lead", 1],
    ["Salvar lead", "Lead quente?"],
    ["Lead quente?", "Avisar o vendedor", 0],
    ["Lead quente?", "Enviar conteúdo", 1],
  ],
);

// 3. Marketing ----------------------------------------------------------------

salvar(
  "3-marketing-campanhas.json",
  "marketingCampanhas",
  "3. Marketing: resumo semanal das campanhas",
  [
    nota(-40, -240, 560, 160, "## Marketing\nToda segunda às 8h, busca o resultado das campanhas, calcula custo por lead e retorno, e manda o resumo com o que pausar ou ampliar."),
    no("Segunda às 8h", "scheduleTrigger", 1.2, 0, -80, { rule: { interval: [{ field: "weeks", weeksInterval: 1, triggerAtDay: [1], triggerAtHour: 8, triggerAtMinute: 0 }] } }),
    webhook("Pedir agora", "campanhas", 0, 100),
    http("Buscar campanhas", 240, 0, "GET", "/campanhas"),
    codigo("Analisar", 460, 0, `
const reais = (v) => 'R$ ' + v.toFixed(2).replace('.', ',');
const linhas = $input.first().json.campanhas.map((c) => {
  const cpl = c.leads ? c.investimento / c.leads : null;
  const roas = c.investimento ? c.receita / c.investimento : 0;
  const acao = c.investimento < 200 ? 'aguardar mais dados' : roas < 1 ? 'pausar' : roas >= 4 ? 'ampliar' : 'manter';
  return { ...c, cpl, roas, acao };
}).sort((a, b) => b.roas - a.roas);

const investimento = linhas.reduce((s, c) => s + c.investimento, 0);
const receita = linhas.reduce((s, c) => s + c.receita, 0);
const texto = [
  'Resumo das campanhas',
  'Investimento: ' + reais(investimento) + ' | Receita: ' + reais(receita) + ' | Retorno: ' + (receita / investimento).toFixed(2),
  ...linhas.map((c) => c.nome + ': custo por lead ' + (c.cpl === null ? 'sem leads' : reais(c.cpl)) + ', retorno ' + c.roas.toFixed(2) + ' -> ' + c.acao),
].join('\\n');
return [{ json: { texto, linhas } }];`),
    http("Enviar resumo", 680, 0, "POST", "/mensagens", "{ para: 'time-marketing', canal: 'chat', texto: $json.texto }"),
  ],
  [
    ["Segunda às 8h", "Buscar campanhas"],
    ["Pedir agora", "Buscar campanhas"],
    ["Buscar campanhas", "Analisar"],
    ["Analisar", "Enviar resumo"],
  ],
);
