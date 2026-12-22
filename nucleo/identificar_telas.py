# =====================================================================
#  identificar_telas.py — mostra um número grande em cada monitor por
#  alguns segundos (igual ao "Identificar" do Windows), para o operador
#  saber qual é qual. Usado quando a camada de projeção não está aberta.
#  Uso: pythonw identificar_telas.py '<json das telas>'
# =====================================================================

import json
import sys

try:
    import ctypes
    ctypes.windll.shcore.SetProcessDpiAwareness(2)  # pixels reais, iguais aos do servidor
except Exception:
    pass

SEGUNDOS = 3.5


def _texto(t):
    return f"{t.get('rotulo') or 'Monitor'} · {t['largura']}×{t['altura']}" + (" · PRINCIPAL" if t.get("principal") else "")


def mostrar_windows(telas):
    """No .exe: janelas do próprio Windows (Windows Forms, que já vem por causa da janela do app).
    Assim o .exe não carrega o Tcl/Tk: eram ~900 arquivos descompactados a cada abertura."""
    import clr
    clr.AddReference("System.Windows.Forms")
    clr.AddReference("System.Drawing")
    from System.Drawing import Color, ContentAlignment, Font, FontStyle, GraphicsUnit, Point, Size
    from System.Windows.Forms import (Application, DockStyle, Form, FormBorderStyle, FormStartPosition, Label, Padding,
                                      Timer)
    formas = []
    for t in telas:
        f = Form()
        f.FormBorderStyle = getattr(FormBorderStyle, "None")
        f.StartPosition = FormStartPosition.Manual
        f.ShowInTaskbar = False
        f.TopMost = True
        f.Size = Size(520, 330)
        f.Location = Point(t["x"] + (t["largura"] - 520) // 2, t["y"] + (t["altura"] - 330) // 2)
        f.BackColor = Color.FromArgb(37, 99, 235)
        f.Padding = Padding(4)
        numero, detalhe = Label(), Label()
        for r, texto, tamanho, cor in ((numero, str(t["indice"]), 160, Color.White),
                                       (detalhe, _texto(t), 22, Color.FromArgb(191, 219, 254))):
            r.Text = texto
            r.Font = Font("Segoe UI", float(tamanho), FontStyle.Bold, GraphicsUnit.Pixel)
            r.ForeColor = cor
            r.BackColor = Color.FromArgb(14, 21, 38)
            r.TextAlign = ContentAlignment.MiddleCenter
            r.AutoSize = False
        detalhe.Height = 70
        detalhe.Dock = DockStyle.Bottom
        numero.Dock = DockStyle.Fill
        f.Controls.Add(numero)
        f.Controls.Add(detalhe)
        f.Show()
        formas.append(f)
    relogio = Timer()
    relogio.Interval = int(SEGUNDOS * 1000)
    relogio.Tick += lambda *_: Application.Exit()
    relogio.Start()
    Application.Run()


def mostrar_tk(telas):
    import tkinter as tk
    raiz = tk.Tk()
    raiz.withdraw()
    for t in telas:
        w = tk.Toplevel(raiz)
        w.overrideredirect(True)
        w.attributes("-topmost", True)
        largura, altura = 520, 330
        x = t["x"] + (t["largura"] - largura) // 2
        y = t["y"] + (t["altura"] - altura) // 2
        w.geometry(f"{largura}x{altura}+{x}+{y}")
        w.configure(bg="#0e1526", highlightthickness=4, highlightbackground="#2563eb")
        tk.Label(w, text=str(t["indice"]), fg="#ffffff", bg="#0e1526",
                 font=("Segoe UI", 120, "bold")).pack(pady=(10, 0))
        tk.Label(w, text=_texto(t), fg="#bfdbfe", bg="#0e1526", font=("Segoe UI", 16, "bold")).pack()
    raiz.after(int(SEGUNDOS * 1000), raiz.destroy)
    raiz.mainloop()


def main():
    telas = json.loads(sys.argv[1]) if len(sys.argv) > 1 else []
    if not telas:
        return
    (mostrar_windows if getattr(sys, "frozen", False) else mostrar_tk)(telas)


if __name__ == "__main__":
    main()
