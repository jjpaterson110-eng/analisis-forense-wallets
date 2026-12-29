# Análisis forense de wallets

En Solana todo queda registrado, pero en bruto: miles de transacciones sin etiquetas. Es fácil equivocarse: creer que una wallet gana cuando vende tokens que le llegaron gratis, ver solo la mitad de un operador que usa varias wallets, o juntar dos wallets que en realidad opera un tercero.

Esta herramienta convierte el historial público de una wallet en algo auditable: qué ganó de verdad, cómo opera y con quién. Le sirve a quien investiga un fraude, a un área de cumplimiento (AML/KYT) o a quien debe verificar el desempeño que declara una contraparte.

## De dónde salió

La armé investigando operadores reales de Solana entre septiembre y noviembre de 2026.

Con el primero, un operador, bajé 15.712 transacciones y reconstruí su saldo: 75,69 SOL contra 75,38 SOL reales, así que el historial estaba completo. Luego apareció una segunda wallet con 99 % de coincidencia en lo que compraba y 0 segundos de separación mediana. Era la misma orden partida en dos.

El segundo caso, un grupo, me enseñó lo más importante. Sus wallets se pasaban tokens entre sí, y medidas una por una cada transferencia parecía una pérdida en una y una ganancia gratis en la otra. Por eso las medí como una sola entidad. La primera medición tenía 7 wallets, pero al revisar quién firmaba vi que a 2 las firmaba un tercero que repartía tokens en lote: compraban lo mismo y en el mismo segundo, pero eran otra operación. El grupo confirmado quedó en 2 wallets: +629 SOL netos sobre 10.706 desplegados (+5,9 %), con 27 % de acierto.

La lección: coincidir en activos y en segundos no prueba un mismo dueño. Hay que verificar quién firma antes de atribuir, y ahora la herramienta lo hace sola.

Los casos reales no se publican. La demo reproduce los mismos patrones con datos inventados.

## Qué hace

- Baja el historial de una wallet y clasifica cada transacción por sus cambios de balance.
- Calcula el resultado verificable: solo cuenta lo que tuvo un costo pagado.
- Reconstruye el saldo y lo compara con el real, como control.
- Perfila tamaños de posición, salidas y horario (con una zona horaria probable).
- Compara candidatas contra una wallet base (activos en común, segundos de diferencia, firmante) y da un veredicto.
- Mide varias wallets como un solo grupo.

## La demo

```text
$ npm run demo

Candidata                               Coinc.  Separación  Firma propia  Veredicto
Demo…1cLx Grupo B · wallet 2              89 %         0 s          89 %  MISMO OPERADOR
Demo…wEvX Grupo B · puente                 0 %           —          49 %  PUENTE
Demo…KCvz Tercero C · firmante externo    51 %         2 s           0 %  REVISAR FIRMANTE

Suma wallet por wallet: −174,98 SOL  ← distorsionado por las transferencias internas
RESULTADO DEL GRUPO .......... +106,59 SOL  (ROI +11,6 %)
```

El "tercero" compra lo mismo que el grupo con 2 segundos de diferencia, pero no firma ninguna de sus transacciones, así que queda en revisión. Y el grupo, que sumado wallet por wallet parece perder, en realidad gana.

## Cómo correrlo

```bash
npm run demo   # sin clave ni internet
npm test       # 7 pruebas
```

Con datos reales necesitas una clave de Helius en `HELIUS_API_KEY` (ver `.env.example`).

## Límites

- Solo lee datos públicos. No firma ni mueve fondos.
- Todo está en SOL: no convierte a dólares ni a pesos, y las posiciones abiertas se cuentan a costo.
- La zona horaria y el veredicto de clúster son hipótesis para priorizar una investigación, no pruebas de quién es el dueño.
- Si se cruza una wallet con una persona con nombre propio, eso ya es tratamiento de datos personales (Ley 1581 de 2012) y necesita una base legal.

---

Juan José Giraldo Aristizabal · Finanzas, EAFIT · [LinkedIn](https://www.linkedin.com/in/juan-jos%C3%A9-giraldo-aristizabal-8a795b229)
Construido con Node.js y con ayuda de agentes de IA (Claude Code). El método y los criterios salen de mi investigación.
