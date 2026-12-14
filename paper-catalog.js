export class Paper {
  constructor({ citation, category, url }) {
    if (typeof citation !== "string" || citation.trim() === "") {
      throw new TypeError("논문 제목 또는 인용 정보가 필요합니다.");
    }
    if (typeof category !== "string" || category.trim() === "") {
      throw new TypeError("논문 주제가 필요합니다.");
    }
    if (new URL(url).protocol !== "https:") {
      throw new TypeError("논문 링크는 HTTPS 주소여야 합니다.");
    }

    this.citation = citation.trim();
    this.category = category.trim();
    this.url = url;
    Object.freeze(this);
  }

  isInCategory(category) {
    return this.category === category;
  }
}

export class PaperCatalog {
  #papers;
  #categories;
  #selectedCategory = null;

  constructor(papers) {
    this.#papers = [...papers];
    this.#categories = new Set(this.#papers.map(paper => paper.category));
  }

  get categories() {
    return [...this.#categories];
  }

  get selectedCategory() {
    return this.#selectedCategory;
  }

  selectCategory(category) {
    if (category !== null && !this.#categories.has(category)) {
      throw new RangeError(`등록되지 않은 논문 주제입니다: ${category}`);
    }
    this.#selectedCategory = category;
  }

  get visiblePapers() {
    if (this.#selectedCategory === null) {
      return [...this.#papers];
    }
    return this.#papers.filter(paper => paper.isInCategory(this.#selectedCategory));
  }
}
