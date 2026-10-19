/**
 * Identity guarda los textos libres con las entidades HTML escapadas
 * (`HtmlUtils.htmlEscape`). React ya escapa al renderizar, así que se
 * decodifican para no mostrar `&amp;` literal; el resultado solo se usa como
 * texto, nunca como HTML.
 */
export function decodeEntities(value: string): string {
  return new DOMParser().parseFromString(value, 'text/html').documentElement.textContent ?? value;
}
