# Automações com n8n: vendas, CRM e marketing

> Projeto de portfólio. A escola de cursos online, os clientes e os números são fictícios.

Três fluxos de n8n para problemas comuns de quem vende pela internet. O CRM, o envio de mensagens e a
plataforma de anúncios são simulados por um servidor pequeno, então dá para rodar tudo sem criar conta
em lugar nenhum.

## 1. Vendas: recuperação de carrinho e pagamento

![Fluxo de vendas](docs/1-vendas-recuperacao.svg)

Recebe os avisos da plataforma de pagamento (carrinho abandonado, compra aprovada, recusada e
cancelada), atualiza o CRM e fala com o cliente.

- O carrinho abandonado espera uma hora e confere o CRM de novo. Quem comprou nesse tempo não recebe
  lembrete.
- Aviso repetido é ignorado. Plataformas de pagamento reenviam o mesmo aviso com frequência.

## 2. CRM: qualificação de leads

![Fluxo de CRM](docs/2-crm-qualificacao.svg)

Limpa o cadastro do formulário, dá uma nota pelo cargo, origem, tipo de e-mail e pedido de contato, e
decide o caminho: lead quente vai para o vendedor na hora, os outros recebem conteúdo. Quem já é cliente
não volta a ser lead; o time de CS é avisado.

## 3. Marketing: resumo semanal das campanhas

![Fluxo de marketing](docs/3-marketing-campanhas.svg)

Toda segunda às 8h, calcula custo por lead e retorno de cada campanha e manda um resumo com o que pausar,
manter ou ampliar. Campanha com pouco investimento fica como "aguardar mais dados".

## Como rodar

Precisa de Docker. No Windows, use o Git Bash.

```bash
export ESPERA_CARRINHO_SEGUNDOS=4   # sem isso, a espera do carrinho é de uma hora
docker compose up -d --wait
sh scripts/instalar.sh              # importa e ativa os três fluxos
node --test testes/fluxos.test.mjs  # precisa do Node 22 ou mais novo
```

Para ver os fluxos, abra http://127.0.0.1:5678 e crie o usuário local que o n8n pede no primeiro acesso.
Para testar à mão:

```bash
curl -X POST http://127.0.0.1:5678/webhook/pagamento -H "Content-Type: application/json" \
  -d '{"id": 1, "tipo": "compra_aprovada", "nome": "Ana", "email": "ana@exemplo.com"}'
curl http://127.0.0.1:8300/estado   # o que chegou no CRM e nas mensagens
```

`docker compose down` para tudo; com `-v`, apaga também os dados do n8n.

## O que os testes conferem

São oito testes que disparam os webhooks do n8n de verdade e olham o resultado no CRM e nas mensagens.
Além do caminho normal: aviso repetido, compra feita durante a espera, cliente que preenche o formulário
de novo e CRM fora do ar por alguns instantes.

## O que falta para uso real

- Trocar o servidor simulado pelas credenciais do CRM, do canal de mensagens e dos anúncios.
- Proteger os webhooks com a assinatura da plataforma de pagamento. Aqui eles aceitam qualquer chamada.
- Avisar alguém quando um fluxo falhar depois das três tentativas.
- Respeitar o consentimento do cliente para receber mensagens (LGPD).

Os fluxos são escritos em `scripts/gerar_fluxos.mjs`, que gera os arquivos JSON e os desenhos acima.
