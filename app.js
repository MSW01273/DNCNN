import { Artifact, ArtifactCatalog } from "./artifact-catalog.js";
import { artifacts } from "./artifact-data.js";

class ArtifactGallery {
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
    const artifacts = this.#catalog.visibleArtifacts;
    for (const [category, button] of this.#buttons) {
      button.setAttribute("aria-pressed", String(category === this.#catalog.selectedCategory));
    }
    this.#count.textContent = `산출물 ${artifacts.length}개`;
    this.#results.replaceChildren(...artifacts.map(artifact => this.#makeCard(artifact)));
  }

  #makeCard(artifact) {
    const card = document.createElement("article");
    const title = document.createElement("h2");
    const description = document.createElement("p");
    const link = document.createElement("a");
    title.textContent = artifact.title;
    description.textContent = artifact.description;
    link.href = artifact.path;
    link.textContent = artifact.action;
    card.append(title, description);
    if (artifact.previewPath) {
      const preview = document.createElement("img");
      preview.src = artifact.previewPath;
      preview.alt = artifact.previewAlt;
      preview.width = 575;
      preview.height = 462;
      card.append(preview);
    }
    card.append(link);
    return card;
  }
}

new ArtifactGallery(new ArtifactCatalog(artifacts.map(data => new Artifact(data))), {
  filters: document.querySelector("#artifact-filters"),
  count: document.querySelector("#artifact-count"),
  results: document.querySelector("#artifact-results"),
}).mount();
