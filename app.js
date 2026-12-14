import { paperGroups } from "./paper-data.js";
import { Paper, PaperCatalog } from "./paper-catalog.js";

class PaperCatalogView {
  #catalog;
  #filters;
  #count;
  #results;
  #buttons = new Map();

  constructor(catalog, { filters, count, results }) {
    this.#catalog = catalog;
    this.#filters = filters;
    this.#count = count;
    this.#results = results;
  }

  mount() {
    this.#addFilter(null, "전체");
    for (const category of this.#catalog.categories) {
      this.#addFilter(category, category);
    }
    this.#render();
  }

  #addFilter(category, label) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", () => {
      this.#catalog.selectCategory(category);
      this.#render();
    });
    this.#buttons.set(category, button);
    this.#filters.append(button);
  }

  #render() {
    const papers = this.#catalog.visiblePapers;
    for (const [category, button] of this.#buttons) {
      button.setAttribute("aria-pressed", String(category === this.#catalog.selectedCategory));
    }
    this.#count.textContent = `${papers.length}편의 논문`;

    const sections = document.createDocumentFragment();
    const lists = new Map();
    for (const paper of papers) {
      if (!lists.has(paper.category)) {
        const section = document.createElement("section");
        const heading = document.createElement("h2");
        const list = document.createElement("ul");
        heading.textContent = paper.category;
        section.append(heading, list);
        sections.append(section);
        lists.set(paper.category, list);
      }

      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = paper.url;
      link.textContent = paper.citation;
      item.append(link);
      lists.get(paper.category).append(item);
    }

    if (papers.length === 0) {
      const message = document.createElement("p");
      message.textContent = "등록된 논문이 없습니다.";
      sections.append(message);
    }
    this.#results.replaceChildren(sections);
  }
}

const papers = paperGroups.flatMap(({ category, entries }) =>
  entries.map(entry => new Paper({ ...entry, category }))
);

new PaperCatalogView(new PaperCatalog(papers), {
  filters: document.querySelector("#paper-filters"),
  count: document.querySelector("#result-count"),
  results: document.querySelector("#paper-results"),
}).mount();
