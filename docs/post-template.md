---
# Post front-matter template. Copy this block to _posts/YYYY-MM-DD-slug.md.
# The filename date and slug make the URL: /YYYY/MM/DD/slug.html.
# This file sits in docs/, which _config.yml excludes, so it is never built.

layout: post                       # optional: _config.yml defaults posts to "post"
author: Diyaz Yakubov              # not read by any layout; kept to match Medium-synced posts
title: "Post Title"                # <h1>, <title>, breadcrumbs, share text, newsletter subject
date: 2027-01-01 08:00:00 UTC      # post date and datePublished; a future date hides the post until a build after it
description: "One or two sentences." # meta/og description and newsletter text; falls back to the excerpt
excerpt_separator: <!--more-->     # Jekyll: text before this marker is the excerpt (description fallback)
tags: [tag-one, tag-two]           # shown on the post; drives related posts, /blog.html?tag=, series pages
background: /assets/images/posts/2027-01-01-slug/img-01.jpg # hero image on the post, and share image if `image` is unset
# image: /assets/images/posts/2027-01-01-slug/share.jpg   # share image (og/twitter/JSON-LD) only; wins over background
# seo_title: "Search-friendly title"                       # <title> and og/twitter title only; nav keeps `title`
# original_link: https://medium.com/@diyaz.yakubov/...     # Medium URL; shows "Originally published on Medium" (set by medium_to_md.rb)
# last_modified: 2027-02-01 08:00:00 UTC                   # JSON-LD dateModified after a meaningful edit; defaults to date
---
First paragraph. It becomes the excerpt.

<!--more-->

Rest of the post.
