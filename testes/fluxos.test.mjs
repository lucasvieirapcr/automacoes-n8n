// Dispara os webhooks do n8n e confere o que chegou no CRM e nas mensagens.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

const N8N = process.env.N8N_URL ?? "http://127.0.0.1:5678/webhook";
const SERVICOS = process.env.SERVICOS_URL ?? "http://127.0.0.1:8300";
const ESPERA = Number(process.env.ESPERA_CARRINHO_SEGUNDOS ?? 4) * 1000;

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const enviar = (url, corpo) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo ?? {}) });
const estado = async () => (await fetch(`${SERVICOS}/estado`)).json();

async function disparar(caminho, corpo) {
  const resposta = await enviar(`${N8N}/${caminho}`, corpo);
  assert.equal(resposta.status, 200, await resposta.text());
}

async function ate(condicao, descricao, limite = 15000) {
  const fim = Date.now() + limite;
  while (Date.now() < fim) {
    const atual = await estado();
    if (condicao(atual)) return atual;
    await dormir(200);
  }
  assert.fail(`não aconteceu: ${descricao}. Estado: ${JSON.stringify(await estado())}`);
}

const aviso = (id, tipo, nome = "Ana") => ({ id, tipo, nome, email: `${nome.toLowerCase()}@exemplo.com` });
const etapa = (e, nome) => e.contatos[`${nome}@exemplo.com`]?.etapa;

beforeEach(() => enviar(`${SERVICOS}/reiniciar`));

test("cada aviso de pagamento atualiza o CRM e manda a mensagem certa", async () => {
  await disparar("pagamento", aviso(1, "compra_aprovada", "Ana"));
  await disparar("pagamento", aviso(2, "pagamento_recusado", "Bruno"));
  await disparar("pagamento", aviso(3, "compra_cancelada", "Carla"));
  const e = await ate((x) => x.mensagens.length === 3, "três mensagens");
  assert.deepEqual([etapa(e, "ana"), etapa(e, "bruno"), etapa(e, "carla")], ["cliente", "pagamento_recusado", "cancelado"]);
  const texto = (nome) => e.mensagens.find((m) => m.para === `${nome}@exemplo.com`).texto;
  assert.match(texto("ana"), /aprovada/);
  assert.match(texto("bruno"), /Pix/);
  assert.match(texto("carla"), /motivo/);
});

test("carrinho abandonado recebe o lembrete só depois da espera", async () => {
  await disparar("pagamento", aviso(1, "carrinho_abandonado"));
  const antes = await ate((x) => etapa(x, "ana") === "carrinho_aberto", "carrinho no CRM");
  assert.equal(antes.mensagens.length, 0);
  const depois = await ate((x) => x.mensagens.length === 1, "lembrete", ESPERA + 15000);
  assert.match(depois.mensagens[0].texto, /carrinho/);
});

test("quem compra durante a espera não recebe o lembrete", async () => {
  await disparar("pagamento", aviso(1, "carrinho_abandonado"));
  await ate((x) => etapa(x, "ana") === "carrinho_aberto", "carrinho no CRM");
  await disparar("pagamento", aviso(2, "compra_aprovada"));
  await ate((x) => x.mensagens.length === 1, "mensagem de acesso");
  await dormir(ESPERA + 4000);
  const e = await estado();
  assert.equal(e.mensagens.length, 1);
  assert.match(e.mensagens[0].texto, /aprovada/);
});

test("aviso repetido e carrinho de quem já é cliente não geram nada", async () => {
  await disparar("pagamento", aviso(1, "compra_aprovada"));
  await ate((x) => x.mensagens.length === 1, "mensagem de acesso");
  await disparar("pagamento", aviso(1, "compra_aprovada"));
  await disparar("pagamento", aviso(2, "carrinho_abandonado"));
  await ate((x) => x.eventos.length === 2, "segundo aviso registrado");
  await dormir(2000);
  const e = await estado();
  assert.equal(e.mensagens.length, 1);
  assert.equal(etapa(e, "ana"), "cliente");
});

test("CRM fora do ar por instantes não perde a venda", async () => {
  await enviar(`${SERVICOS}/falhas`, { quantidade: 2 });
  await disparar("pagamento", aviso(1, "compra_aprovada"));
  const e = await ate((x) => x.mensagens.length === 1, "mensagem depois das novas tentativas");
  assert.equal(etapa(e, "ana"), "cliente");
  assert.equal(e.falhas, 0);
});

test("lead quente vai para o vendedor e lead frio recebe conteúdo", async () => {
  await disparar("lead", { nome: "Diana", email: " Diana@Empresa-Exemplo.com ", telefone: "(00) 00000-0001", cargo: "diretoria", origem: "indicacao", pediu_contato: true });
  await disparar("lead", { nome: "Edu", email: "edu@gmail.com", origem: "anuncio" });
  const e = await ate((x) => x.mensagens.length === 2, "duas mensagens");
  const diana = e.contatos["diana@empresa-exemplo.com"];
  assert.equal(diana.nota, 100);
  assert.equal(diana.etapa, "lead_quente");
  assert.equal(diana.telefone, "00000000001");
  assert.equal(e.contatos["edu@gmail.com"].etapa, "lead_frio");
  assert.match(e.mensagens.find((m) => m.para === "time-vendas").texto, /Diana/);
  assert.ok(e.mensagens.some((m) => m.para === "edu@gmail.com"));
});

test("cliente que preenche o formulário não volta a ser lead", async () => {
  await disparar("pagamento", aviso(1, "compra_aprovada"));
  await ate((x) => x.mensagens.length === 1, "mensagem de acesso");
  await disparar("lead", { nome: "Ana", email: "ana@exemplo.com", pediu_contato: true });
  const e = await ate((x) => x.mensagens.length === 2, "aviso ao CS");
  assert.equal(e.mensagens[1].para, "time-cs");
  assert.equal(etapa(e, "ana"), "cliente");
});

test("resumo de campanhas diz o que pausar e o que ampliar", async () => {
  await disparar("campanhas");
  const e = await ate((x) => x.mensagens.length === 1, "resumo");
  const { texto } = e.mensagens[0];
  assert.match(texto, /Investimento: R\$ 3950,00 \| Receita: R\$ 13916,00 \| Retorno: 3\.52/);
  assert.match(texto, /Público frio.*-> pausar/);
  assert.match(texto, /Remarketing.*-> ampliar/);
  assert.match(texto, /Vídeo.*-> manter/);
  assert.match(texto, /público novo: custo por lead sem leads.*-> aguardar/);
});
