# =====================================================================
#  qrcodigo.py — gera QR Code (em SVG) sem instalar nada.
#  Usado para mostrar o link dos celulares no painel do computador.
#  Modo byte, correção de erro nível M, versões 1 a 10 (até ~210 letras).
# =====================================================================

# Por versão (1..10), nível M: (bytes de correção por bloco, número de blocos)
_ECC_M = {1: (10, 1), 2: (16, 1), 3: (26, 1), 4: (18, 2), 5: (24, 2),
          6: (16, 4), 7: (18, 4), 8: (22, 4), 9: (22, 5), 10: (26, 5)}


def _modulos_brutos(ver):
    r = (16 * ver + 128) * ver + 64
    if ver >= 2:
        n = ver // 7 + 2
        r -= (25 * n - 10) * n - 55
        if ver >= 7:
            r -= 36
    return r


def _capacidade_dados(ver):
    ecc, blocos = _ECC_M[ver]
    return _modulos_brutos(ver) // 8 - ecc * blocos


def _gf_mul(x, y):
    z = 0
    for i in reversed(range(8)):
        z = (z << 1) ^ ((z >> 7) * 0x11D)
        z ^= ((y >> i) & 1) * x
    return z


def _rs_divisor(grau):
    r = [0] * (grau - 1) + [1]
    raiz = 1
    for _ in range(grau):
        for j in range(grau):
            r[j] = _gf_mul(r[j], raiz)
            if j + 1 < grau:
                r[j] ^= r[j + 1]
        raiz = _gf_mul(raiz, 0x02)
    return r


def _rs_resto(dados, divisor):
    r = [0] * len(divisor)
    for b in dados:
        fator = b ^ r.pop(0)
        r.append(0)
        for i, coef in enumerate(divisor):
            r[i] ^= _gf_mul(coef, fator)
    return r


def _bit(x, i):
    return (x >> i) & 1 != 0


class _QR:
    def __init__(self, ver, codewords):
        self.ver = ver
        self.n = ver * 4 + 17
        self.m = [[False] * self.n for _ in range(self.n)]
        self.f = [[False] * self.n for _ in range(self.n)]
        self._padroes()
        dados = self._intercalar(codewords)
        self._desenhar(dados)
        melhor, menor = 0, None
        for mascara in range(8):
            self._mascarar(mascara)
            self._formato(mascara)
            p = self._penalidade()
            if menor is None or p < menor:
                melhor, menor = mascara, p
            self._mascarar(mascara)  # desfaz
        self._mascarar(melhor)
        self._formato(melhor)

    def _set(self, x, y, escuro):
        self.m[y][x] = escuro
        self.f[y][x] = True

    def _padroes(self):
        n = self.n
        for i in range(n):
            self._set(6, i, i % 2 == 0)
            self._set(i, 6, i % 2 == 0)
        for cx, cy in ((3, 3), (n - 4, 3), (3, n - 4)):
            for dy in range(-4, 5):
                for dx in range(-4, 5):
                    x, y = cx + dx, cy + dy
                    if 0 <= x < n and 0 <= y < n:
                        self._set(x, y, max(abs(dx), abs(dy)) not in (2, 4))
        pos = self._posicoes_alinhamento()
        k = len(pos)
        for i in range(k):
            for j in range(k):
                if (i == 0 and j == 0) or (i == 0 and j == k - 1) or (i == k - 1 and j == 0):
                    continue
                for dy in range(-2, 3):
                    for dx in range(-2, 3):
                        self._set(pos[i] + dx, pos[j] + dy, max(abs(dx), abs(dy)) != 1)
        self._formato(0)
        if self.ver >= 7:
            r = self.ver
            for _ in range(12):
                r = (r << 1) ^ ((r >> 11) * 0x1F25)
            bits = self.ver << 12 | r
            for i in range(18):
                b = _bit(bits, i)
                a, c = n - 11 + i % 3, i // 3
                self._set(a, c, b)
                self._set(c, a, b)

    def _posicoes_alinhamento(self):
        if self.ver == 1:
            return []
        k = self.ver // 7 + 2
        passo = (self.ver * 4 + k * 2 + 1) // (k * 2 - 2) * 2
        r = [self.n - 7 - i * passo for i in range(k - 1)] + [6]
        return list(reversed(r))

    def _formato(self, mascara):
        dados = (0 << 3) | mascara  # nível M = 0
        r = dados
        for _ in range(10):
            r = (r << 1) ^ ((r >> 9) * 0x537)
        bits = (dados << 10 | r) ^ 0x5412
        n = self.n
        for i in range(6):
            self._set(8, i, _bit(bits, i))
        self._set(8, 7, _bit(bits, 6))
        self._set(8, 8, _bit(bits, 7))
        self._set(7, 8, _bit(bits, 8))
        for i in range(9, 15):
            self._set(14 - i, 8, _bit(bits, i))
        for i in range(8):
            self._set(n - 1 - i, 8, _bit(bits, i))
        for i in range(8, 15):
            self._set(8, n - 15 + i, _bit(bits, i))
        self._set(8, n - 8, True)

    def _intercalar(self, dados):
        ecc, blocos = _ECC_M[self.ver]
        brutos = _modulos_brutos(self.ver) // 8
        curtos = blocos - brutos % blocos
        tam_curto = brutos // blocos
        div = _rs_divisor(ecc)
        lista, k = [], 0
        for i in range(blocos):
            d = list(dados[k:k + tam_curto - ecc + (0 if i < curtos else 1)])
            k += len(d)
            e = _rs_resto(d, div)
            if i < curtos:
                d.append(0)
            lista.append(d + e)
        r = []
        for i in range(len(lista[0])):
            for j, b in enumerate(lista):
                if i != tam_curto - ecc or j >= curtos:
                    r.append(b[i])
        return r

    def _desenhar(self, dados):
        n, i = self.n, 0
        direita = n - 1
        while direita >= 1:
            if direita == 6:
                direita = 5
            for v in range(n):
                for j in range(2):
                    x = direita - j
                    subindo = (direita + 1) & 2 == 0
                    y = n - 1 - v if subindo else v
                    if not self.f[y][x] and i < len(dados) * 8:
                        self.m[y][x] = _bit(dados[i >> 3], 7 - (i & 7))
                        i += 1
            direita -= 2

    def _mascarar(self, k):
        regras = (
            lambda x, y: (x + y) % 2 == 0,
            lambda x, y: y % 2 == 0,
            lambda x, y: x % 3 == 0,
            lambda x, y: (x + y) % 3 == 0,
            lambda x, y: (x // 3 + y // 2) % 2 == 0,
            lambda x, y: x * y % 2 + x * y % 3 == 0,
            lambda x, y: (x * y % 2 + x * y % 3) % 2 == 0,
            lambda x, y: ((x + y) % 2 + x * y % 3) % 2 == 0,
        )
        regra = regras[k]
        for y in range(self.n):
            for x in range(self.n):
                if not self.f[y][x] and regra(x, y):
                    self.m[y][x] = not self.m[y][x]

    def _penalidade(self):
        n, m, p = self.n, self.m, 0
        linhas = [m[y] for y in range(n)] + [[m[y][x] for y in range(n)] for x in range(n)]
        for linha in linhas:
            corrida, cor = 1, linha[0]
            for v in linha[1:]:
                if v == cor:
                    corrida += 1
                else:
                    if corrida >= 5:
                        p += corrida - 2
                    corrida, cor = 1, v
            if corrida >= 5:
                p += corrida - 2
            s = "".join("1" if v else "0" for v in linha)
            for padrao in ("10111010000", "00001011101"):
                p += 40 * s.count(padrao)
        for y in range(n - 1):
            for x in range(n - 1):
                if m[y][x] == m[y][x + 1] == m[y + 1][x] == m[y + 1][x + 1]:
                    p += 3
        escuros = sum(sum(1 for v in linha if v) for linha in m)
        p += abs(escuros * 20 - n * n * 10) // (n * n) * 10
        return p


def gerar_matriz(texto):
    """Lista de linhas (True = módulo escuro) do QR Code do texto."""
    dados = texto.encode("utf-8")
    for ver in range(1, 11):
        bits_contagem = 8 if ver <= 9 else 16
        if 4 + bits_contagem + len(dados) * 8 <= _capacidade_dados(ver) * 8:
            break
    else:
        raise ValueError("Texto longo demais para o QR Code.")
    cap = _capacidade_dados(ver) * 8
    bits = []

    def poe(valor, tamanho):
        bits.extend((valor >> i) & 1 for i in reversed(range(tamanho)))

    poe(0b0100, 4)
    poe(len(dados), bits_contagem)
    for b in dados:
        poe(b, 8)
    poe(0, min(4, cap - len(bits)))
    poe(0, (-len(bits)) % 8)
    codewords = [int("".join(map(str, bits[i:i + 8])), 2) for i in range(0, len(bits), 8)]
    preenchimento = 0xEC
    while len(codewords) < cap // 8:
        codewords.append(preenchimento)
        preenchimento ^= 0xEC ^ 0x11
    return _QR(ver, codewords).m


def gerar_svg(texto, borda=4):
    m = gerar_matriz(texto)
    n = len(m) + borda * 2
    caminho = "".join(
        f"M{x + borda},{y + borda}h1v1h-1z"
        for y, linha in enumerate(m) for x, escuro in enumerate(linha) if escuro
    )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {n} {n}" shape-rendering="crispEdges">'
        f'<rect width="{n}" height="{n}" fill="#fff"/><path d="{caminho}" fill="#000"/></svg>'
    )
