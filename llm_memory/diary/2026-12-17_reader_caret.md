# Continuous reading line

The caret uses the next character range and falls back to a collapsed point at an end. The reader moves inside a clipped writing area. Paragraph insertion and removal shift the text origin by the measured height difference. Opening a chapter skips both transitions.

Chrome checks covered 1024×768, 390×844 and 844×390. Fixed hint overlap in landscape. The caret matched the next character at a soft wrap. Forward and backward window shifts kept the caret centered. Reduced motion changed both durations to zero. TypeScript, both reader import tests and git diff --check passed. Firefox and Safari remain unchecked.

Browser self-check after transitions settle

```js
const area = document.querySelector('.book-page__body').getBoundingClientRect();
const mark = document.querySelector('#caret').getBoundingClientRect();
console.assert(Math.abs(mark.top + mark.height / 2 - area.top - area.height / 2) <= 0.5);
console.assert(scrollY === 0);
```
