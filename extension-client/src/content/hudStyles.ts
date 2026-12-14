const T =
    "flex;align-items:center;|background:#|;font-weight:|;border:1px solid |font-size:1|color:#|;border-radius:|;white-space:nowrap;|justify-content:|padding:|display:|FFFF|:1px solid #1C1E26|space-between;gap:|border-|px;|.velti-|height:|width:|box-shadow:0 |:not(:disabled)|grid-template-columns:|overflow:hidden;|transform:translate|{position:|px}.|FF4D00|text-overflow:ellipsis;}|cursor:|:none}.|#24262E|inline-|ary-btn|:hover|111216|,minmax(0,1fr));gap:|trade-btn|bottom|9CA3AF|px |center;|0 #7A2300}|;touch-action|00;letter-spacing:.05em;|flex|margin|sw[aria-checked=true]|.5px|text-align:|gap:|636672|EF3B50|;border:0;|!important|st-child{padding-|relative;|absolute;|0 #1C1F28|00;|}.s|min-|nw .".split(
      "|",
    ),
  U =
    "second|383B47|0}.|font|0A0A|}button|repeat(|:active|Y(3px);|;background:|right|transparent|prim|left|17181E|180D0D|outline:0;|:inherit;|opacity:.|ew-resize|}.rz|}.ib|block|0 1|FF;|}.p|pointer|default|-size:9|0%;|top|none|grab|input{| auto |F4F4F6|.82fr |caret-|:focus".split(
      "|",
    ),
  ex = (s: string, r: RegExp, t: string[]) =>
    s.replace(r, (_, k: string) => {
      const c = k.charCodeAt(0);
      return t[c >= 97 ? c - 97 + 26 : c >= 65 ? c - 65 : c - 48 + 52]!;
    });

export const HUD_STYLES = ex(
  ex(
    `:host{all:initial}*{box-sizing:$Obox~F,~h~D~Rcolor~R$t:0~F{$c~a~J~f$0$J0~F:disabled{~S42;$cnot-allowed}svg{$K~W;$s$dw$Yfixed;inset:0~iauto 0;z-index:2147483646;user-select:~f;~D:12$v/1.25 'Inter',-apple-system,BlinkMacSystemFont,sans-serif;$F~j;~D-variant-numeric:tabular-nums;-webkit-~D-smoothing:antialiased}.dg,.dg *{$c~gbing$1~U0,.rz0 *{$c~T$1}$Qhud$Y$3$8$S320$Pmax-$S520$P$B~E0A$D$e$G10$P$W}.h{$R40$P$J~X0$n~X2$P$O$l$M;$K$A$I$N7$P$c~g$q$dh.p,.cp.p{$c~b}.f{$K$A$x7$P$8$S~Cf6{$K$A$x6$P$8$S~Ct{$I$o12$v$C7$r$F$LFF$H}.dt{$S6$P$R6px$G5~d$B$a;$s$dgr{$F$y;$K$A~V{$S26$P$R26px$G6$P$K$f$A$I$o$F$m$D~L~V$h{$F$L~Y$B$i~V.on{$F$a;$B~O;$O$F$a~V.po{$F$a}.wc{$R26$P$J0 8$P$B$i$D$e$G6$P$K$f$A$x5$P$E1$v$C500$H}.wc$h,$Q~A$g$h$U{$O$F~B}.tr{$J8$n14$P$O$l$M;$K$A$I$N8$Ztp{$K$f$A$x6$P$J3$n9$n3$n5$P$B$i$D$e$G6$P$8$S~Cav$Y$3$S20$P$R20px$G5~d$B~O$D#~B;$K$f$A$I$o~D~c$v$C7$6$F$L~Y$s$dam$Y$4~K:-2$P$l:-2$P$S10$P$R10px$G5~d$B~E0A$D$e;$K$A$I$o$7y,.lb{$E3px$C7$6$F$LFF$H~Zx{$E2px$C500$H~Zct{$F$LFF$1$C600$7b{$K$f$A$x5$P$E3px$C6$6$F$LFF$H$7c{$J8$n14$n3$Zsc.s2{$J7$n14$n10$Zsh{$K$A$I$N8$P$t-$l:6$Zmu{$E1px$C5$6$F$y$H$7r{$E1.5$P$F$m$H$W$b.sr b{$F$LFF$C60~Ceb{$F$y;$J2$P$K$f$A}.eb$h,.sg$h{$F$LFF}.g4,.g3,.g2{$Kgrid}.g4{$V~G4$j7$Zg3{$V~G3$j7$Zg2{$V~G2$j8px}$Q$k,$Q~M$g,$Q~A$g{$Oradius:6$P$8$R38px$C7$6$K$f$A$I$o$x4$P$J0 5$P$E3$v}$Q$k{$B$i;$F$LFF$D#$a;$T3$n$p$Q$k$h$U{$B~O}$Q$k~H$U{$X~I$T0 $p$Q$k .u{$E0$v$C5$6$F$m}$Q~M$g{$BD941$6$F$LFF$0$T3$n$p$Q~M$g$h$U,.co$h{$BEB4700}$Q~M$g~H$U{$BBD38$6$X~I$T0 $p$Q~A$g{$B$i;$F$LFF$D$e;$T3$n$5$C6$6$E3px}$Q~A$g~H$U{$X~I$T0 $5}.ml{$K~W;$S10~d$w~N;$t-~e:7$P$E1$P$F$m$H$W$b.ml$h{$F~j}.ar{$O~e$M;$J5$n14$P$K$A$I$N8~Zw{$O~e$M;$J8$n14$n10$Zpn{$B$i$D#1C1E26$G6$P$J6$n9$P$Kgrid;$V~k~k1.56fr~Zc{$J0 7$P$8$S~Cpc:fir$2~N:~Cpc:la$2~K:~Cpc+.pc{$O~N$M~Zk{~D~cpx$C6$r$F$y;text-transform:uppercase;$t-$l:2$Zpv{$E2$v$C7$6$F$LFF$H$W$b.up{$F$a}.dn{$F$z}.fl{$F$m$7bd{$J~X4$Zrw{$J10$n0;$O$l$M;$K$A$I$N8$Zrw.l{$O$l$dsn{$E3px$C500$H$7eg{$K$f$s;$B$i$D$e$G6$P$W$7g{$R30$P$J0 8$P$E2px$C6$6$F$m$H$7g+.sg{$O~N$M$7g.on{$B$a;$F$LFF$C70~Ccs{$S72$P$R30$P$J0 5$P$B$i$D$e$G6$P$F$L~Y$E1.5$P$w$o~Q~l$F$a}.cs::placeholder{$F$y}.cs~m,.cs.on,.sl~m-within{$O$F$a}.tg{$J2$n14$n12$Ztc{$B$i$D$e$G6$P$J7$n8$P$K$A$I$N5$Ztl{$E1px$C600$H$7w$Y$3$S30$P$R16px$G4$P$B24262E;$s$d$u{$B$a$7k$Y$4~e:2$P~N:2$P$S12$P$R12px$G2$P$B$LFF}.$u .sk{$XX(14px)~Zb{$J14$n14$n16$P$K$s;$s-direction:column;$x14$Zsl{$R38$P$J0 7$P$B$i$D#~B$G6$P$K$A$I$o$x3$Zsl.bd{$O$F$z$7l ~h$S10~d$8$S0~J~L$0~Q$F$L~Y$E3$v$C7$6$w~K;~l$F$a$7l .u{$E1px$C5$6$F$m;$s$dsl .u.pct{$E3$v$C70~Cft{$O~e$M;$J10$n14$Zer{$t:~X4$n8$P$J6$n9px$G6$P$B~P$D#$z;$F$L~Y$E1$Zto{$t:~X4$n8$P$J7$n9px$G6$P$B140D0A$D#$a;$K$A$I$N8$P$E1$Zto.e{$B~P;$O$F$z}.to b{$F$L~Y$K~W$C60~Cto span{$F$m}.al{$J7$n14$P$B~P;$O$l:1$nsolid #$z;$K$A$I$N8$P$E1.5$P$F$LFF~U$Y$4~K:2$P$l:2$P$S14$P$R14$P$c~T$q:~f;$K$s;align-items:$s-end;$I$s-end;$J3$P$F~B~U$h{$F$m~U.p{$c~b;~S3;~a-events$dcp{$R34$P$J0 8$n~X0$P$B~E0A$D$e$G8$P$T3$n$5;$K$f$A$x8$P$c~g$q$dco{$R22$P$J0 8$P$BD941$6$F$LFF$G4$P$E1px$C70~C$9sg{$J0 6$P$E1$Z$9cs{$S58$P$E0.5$Z$9tc{$J7$n5$Z$9tl,.$9pv{$E0.5$Z$9pc{$J0 4$Znw $Q$k,.nw $Q~M$g{$E2.5$Z$9wc{$J0 6$P$E0$v}`,
    /~([0-9A-Za-z])/g,
    U,
  ),
  /\$([0-9A-Za-z])/g,
  T,
);
