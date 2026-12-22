/**
 * A percentage on drums, as the loader shows it (PageTransition): the ones
 * roll over at every step, each carry rolls the next drum with it, and the
 * tens and hundreds slide in when first needed.
 *
 * `count` holds three drums (hundreds, tens, ones), each a clipped column
 * with a strip of digits inside: "01" for the hundreds, "01234567890" for
 * the others, each digit 1.3em tall. Returns a setter taking 0–1.
 */
export function drumCounter(count: HTMLElement, drum: string, strip: string) {
  const columns = [...count.querySelectorAll<HTMLElement>(drum)];
  const strips = [...count.querySelectorAll<HTMLElement>(strip)];
  const probe = document.createElement("span");
  probe.textContent = "0";
  probe.style.cssText = "position:absolute;visibility:hidden";
  count.appendChild(probe);
  const digit =
    probe.getBoundingClientRect().width /
    parseFloat(getComputedStyle(count).fontSize);
  probe.remove();
  const smooth = (u: number) => {
    const t = Math.min(1, Math.max(0, u));
    return t * t * (3 - 2 * t);
  };
  return (p: number) => {
    const value = Math.min(1, Math.max(0, p)) * 100;
    const n = Math.floor(value + 1e-6);
    const roll = n >= 100 ? 0 : smooth((value - n - 0.45) / 0.55);
    const ones = n % 10;
    const tens = Math.floor(n / 10) % 10;
    const carry = ones === 9 ? roll : 0;
    const carryTwice = ones === 9 && tens === 9 ? roll : 0;
    const positions = [
      Math.floor(n / 100) + carryTwice,
      tens + carry,
      ones + roll,
    ];
    strips.forEach((item, i) => {
      item.style.transform = `translateY(${-1.3 * positions[i]}em)`;
    });
    if (columns.length < 3) return;
    columns[0].style.width = `${digit * (n >= 100 ? 1 : carryTwice)}em`;
    columns[1].style.width = `${digit * (n >= 10 ? 1 : carry)}em`;
    columns[2].style.width = `${digit}em`;
  };
}
