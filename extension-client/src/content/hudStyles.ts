const T =
  "background:|border-color:|border-radius:|padding:|1px solid #2d3038|grid-template-columns:repeat(|color:|height:|width:|position:|border:|!important|[aria-checked=true]|pointer-events:|cursor:|font-size:|border-top|solid|display:|justify-content:|margin-top:|#17181c|px;|10px|1fr)|px}".split(
    "|",
  );
export const HUD_STYLES =
  `:host{all:initial;font:12px system-ui;$G#f3f0e8}*{box-sizing:border-box}button,input{font:inherit;$Ginherit}button{$Opointer}button:disabled{opacity:.45}.w,.rl{$Jfixed}.w{inset:0 auto auto 0;z-index:2147483647;user-select:none}.dg,.dg *{$Ograbbing$L}.m{font-family:monospace}.p,.d,.c,.bg,.b,.ch,.in,.st,.to{$K$E}.p,.d,.rh{$A$Vf2}.p,.d{box-shadow:0 4px 16px #0009}.p,.hd,.r,.rh,.d,.bd,.al{$Sflex}.p,.hd,.r,.rh{align-items:center;$Tspace-between;gap:6$Z.j{$Tstart}.hd,.p{$Ograb;touch-action:none}.p{$I296$W$H40$W$D0 $X}.d,.bd,.al{flex-direction:column}.d{$I336$Wmax-$H90vh}.d,.c,.to{$C12$Z.d,.bt,.tr,.rl{overflow:hidden}.dm{$A#3a1712$L;$B#f54$L}.hd,.bd,.al,.c{$D7px 9$Z.hd{border-bottom:$E}.bd,.al{gap:5$Z.bd{overflow-y:auto}.c{$A#202228}.em{$I22$W$H22$Wfont:900 $X/22px inherit}.em,.bc{$A#4cf;$G#09131a}.em,.dt,.sw{flex:none}.em,.g3,.tc,.ch{text-align:center}.dt{$I7$W$H7$Z.bg,.ch,.in,.st,.bt{$A$V}.p,.dt,.bg,.bt,.sw,.sk{$C99$Z.bg,.b,.ch,.bc,.bs,.bx,.rh{font:800 $X inherit}.bg,.ch{$P9$Z.bg{$D2px 6$Z.em,.b,.ch,.st,.rh,.bc,.bs,.bx,.in{$C7$Z.b{$D4px 7$Z.b,.to{$A#272a32}.ch{$D3px 2$Z.ch,.mu{$G#9ea1aa}.g4,.g3,.cs{$Sgrid;gap:4$Z.g4{$F4,$Y}.g3{$F3,$Y}.cs{$F6,$Y;$U4$Z.bc,.bs,.bx{$D6px 4$W$K0}.bs{$A#f542;$G#fba;$K1px $R #f546}.bx{$A#f54}.bx,.al{$G#fff}.bt,.sw{$Jrelative}.bt{$H5$Wmargin:5px 0}.bf{$H100%}.sk,.rv,.rn,.rh{$Jabsolute}.st{$D4$Z.sw{$I34$W$H18$W$A#2d3038;$D0;$K0}$M{$A#4cf}.sk{top:2$Wleft:2$W$I14$W$H14$W$A#fff}$M .sk{transform:translateX(16px)}.in,.mu{$P$X}.in{$D3px 5$W$I48$Z.al{$A#7f1d1d}.to{$P11$Z.tr,.rh{white-space:nowrap;text-overflow:ellipsis;min-$I0}.fw{font-weight:800}.mt,.sep{$U5$Z.sep{padding-top:5$W$Q:$E}.w1{$I100%}.rl{z-index:2147483645;$Nnone}.rv,.rn{inset:0 0 auto;$H0}.rn{right:6$W$Q:1.5px dashed}.rs{$Q-style:$R}.rh{right:6$Wtop:-11$W$H22$W$D0 7$W$K1px $R;$Nauto;gap:5$Z.rd{$Ons-resize}`.replace(
    /\$([A-Z])/g,
    (_, k: string) => T[k.charCodeAt(0) - 65]!,
  ) +
  "g3c9 yfb3 rf54 c4cf"
    .split(" ")
    .map(
      (s) =>
        `.${s[0]}1,.c${s[0]}{color:#${s.slice(1)}}.${s[0]}1{border-color:#${s.slice(1)}6;background:#${s.slice(1)}2}`,
    )
    .join("");
