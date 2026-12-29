// CRM, mensagens e anúncios de mentira, para os fluxos rodarem sem conta em lugar nenhum.
import { createServer } from "node:http";

const vazio = () => ({ eventos: [], contatos: {}, mensagens: [], falhas: 0 });
let estado = vazio();

const campanhas = [
  { nome: "Busca - marca", investimento: 800, leads: 64, vendas: 12, receita: 5964 },
  { nome: "Vídeo - aula grátis", investimento: 1500, leads: 210, vendas: 9, receita: 4473 },
  { nome: "Público frio - interesses", investimento: 1200, leads: 38, vendas: 1, receita: 497 },
  { nome: "Remarketing - carrinho", investimento: 300, leads: 22, vendas: 6, receita: 2982 },
  { nome: "Teste - público novo", investimento: 150, leads: 0, vendas: 0, receita: 0 },
];

const rotas = {
  "GET /estado": () => estado,
  "POST /reiniciar": () => (estado = vazio()),
  // As próximas N chamadas ao CRM falham, para testar a nova tentativa do n8n.
  "POST /falhas": (corpo) => ((estado.falhas = corpo.quantidade), {}),

  // Devolve novo=false quando o aviso já passou por aqui.
  "POST /eventos": ({ id }) => {
    const novo = !estado.eventos.includes(id);
    if (novo) estado.eventos.push(id);
    return { novo };
  },
  "POST /mensagens": (corpo) => {
    estado.mensagens.push(corpo);
    return { enviada: true };
  },
  "GET /campanhas": () => ({ campanhas }),
};

const servidor = createServer(async (req, res) => {
  const responder = (codigo, corpo) => {
    res.writeHead(codigo, { "content-type": "application/json" });
    res.end(JSON.stringify(corpo));
  };
  try {
    let texto = "";
    for await (const parte of req) texto += parte;
    const corpo = texto ? JSON.parse(texto) : {};
    const caminho = decodeURIComponent(req.url.split("?")[0]);

    if (caminho.startsWith("/contatos/")) {
      if (estado.falhas > 0) {
        estado.falhas -= 1;
        return responder(503, { erro: "CRM fora do ar" });
      }
      const email = caminho.slice("/contatos/".length);
      if (req.method === "PUT") estado.contatos[email] = { ...estado.contatos[email], ...corpo, email };
      return responder(200, estado.contatos[email] ?? { email, etapa: null });
    }
    const rota = rotas[`${req.method} ${caminho}`];
    return rota ? responder(200, rota(corpo)) : responder(404, { erro: "rota desconhecida" });
  } catch (erro) {
    return responder(400, { erro: erro.message });
  }
});

servidor.listen(8300, () => console.log("serviços fictícios na porta 8300"));
process.on("SIGTERM", () => process.exit(0));
