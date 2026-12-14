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

import tkinter as tk


def main():
    telas = json.loads(sys.argv[1]) if len(sys.argv) > 1 else []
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
        detalhe = f"{t.get('rotulo') or 'Monitor'} · {t['largura']}×{t['altura']}"
        if t.get("principal"):
            detalhe += " · PRINCIPAL"
        tk.Label(w, text=detalhe, fg="#bfdbfe", bg="#0e1526", font=("Segoe UI", 16, "bold")).pack()
    raiz.after(3500, raiz.destroy)
    raiz.mainloop()


if __name__ == "__main__":
    main()
