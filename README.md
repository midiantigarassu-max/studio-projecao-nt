# Studio de Projeção NT

Sistema de boas-vindas da Igreja Novo Tempo Igarassu: cadastro de visitantes pela recepção,
slides com os nomes, vídeos de fundo e tela de projeção transparente.

- **Recepção pela internet:** https://visitantes.pages.dev e https://cadastrar-recepcao.pages.dev, o mesmo app e o mesmo banco (Cloudflare Worker: arquivos em `recepcao/`, API em `functions/api/`, banco D1)
- **App Windows:** `StudioProjecaoNT.exe` nas [Releases](../../releases) (montado pelo GitHub Actions a cada tag `v*`)
- **Manual completo:** [LEIA-ME.md](LEIA-ME.md)

Nenhum dado de visitante, senha ou chave fica neste repositório: tudo isso mora no PC da projeção
(pasta de dados) e nos *secrets* do Cloudflare.
