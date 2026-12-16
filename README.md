# Mapeamento de macro-processos

Site independente com o mapeamento de macro-processos por molde: código, molde, processo, efetivo, horas e homem-hora (efetivo × horas), com subtotal por molde, total da embarcação e filtro por molde.

## Como funciona
- Quem abre o link vê a tabela, só para leitura.
- Para editar, o aparelho precisa da chave: um *fine-grained token* do GitHub com **Contents: Read and write** somente neste repositório. Em "Sou o responsável pelo mapeamento", cole o token. Ele fica guardado só naquele aparelho.
- As alterações vão para o arquivo `mapeamento.json` do ramo `dados` deste repositório (o histórico de commits guarda todas as versões). O ramo `main` tem só o site.
- Se o arquivo de dados ainda não existir, o site parte de `mapeamento-inicial.json`.

## Publicação
GitHub Pages: *Deploy from a branch* › `main` › `/ (root)`.
