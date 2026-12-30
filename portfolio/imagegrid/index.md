---
title: Portfolio
---

<style>
  .image-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 20px;
    margin-top: 20px;
  }
  .image-card {
    text-align: center;
    border: 1px solid #e1e4e8;
    border-radius: 6px;
    padding: 10px;
    background: #fff;
  }
  .image-card img {
    width: 100%;
    height: 180px;
    object-fit: cover;
    border-radius: 4px;
    display: block;
  }
  .image-title {
    margin-top: 10px;
    font-size: 0.85em;
    font-weight: 500;
    color: #24292e;
    word-break: break-all;
  }
</style>

<div class="image-grid">
  {% assign image_exts = ".jpg,.jpeg,.png,.gif,.webp,.svg" | split: "," %}

  {% for file in site.static_files %}
    {% assign file_dir = file.path | remove: file.name %}
    {% assign ext_lower = file.extname | downcase %}
    
    {% if file_dir == "/assets/portfolio/" and image_exts contains ext_lower %}
      <div class="image-card">
        <a href="{{ file.path | relative_url }}" target="_blank">
          <img src="{{ file.path | relative_url }}" alt="{{ file.basename }}" loading="lazy">
        </a>
        <div class="image-title">{{ file.basename }}</div>
      </div>
    {% endif %}
  {% endfor %}
</div>
