const LOCAL_FILE = /^\.\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*$/;

export class Artifact {
  constructor({ title, category, description, path, action, previewPath, previewAlt }) {
    if ([title, category, description, path, action].some(value =>
      typeof value !== "string" || value.trim() === ""
    )) {
      throw new TypeError("산출물에는 제목, 유형, 설명, 경로, 링크 문구가 필요합니다.");
    }
    if (!LOCAL_FILE.test(path) || (previewPath && !LOCAL_FILE.test(previewPath))) {
      throw new RangeError("산출물 링크는 프로젝트 안의 파일을 가리켜야 합니다.");
    }
    Object.assign(this, { title, category, description, path, action, previewPath, previewAlt });
    Object.freeze(this);
  }

  isInCategory(category) {
    return this.category === category;
  }
}

export class ArtifactCatalog {
  #artifacts;
  #categories;
  #selectedCategory = null;

  constructor(artifacts) {
    this.#artifacts = [...artifacts];
    this.#categories = new Set(this.#artifacts.map(artifact => artifact.category));
  }

  get categories() {
    return [...this.#categories];
  }

  get selectedCategory() {
    return this.#selectedCategory;
  }

  selectCategory(category) {
    if (category !== null && !this.#categories.has(category)) {
      throw new RangeError(`등록되지 않은 산출물 유형입니다. (${category})`);
    }
    this.#selectedCategory = category;
  }

  get visibleArtifacts() {
    return this.#selectedCategory === null
      ? [...this.#artifacts]
      : this.#artifacts.filter(artifact => artifact.isInCategory(this.#selectedCategory));
  }
}
