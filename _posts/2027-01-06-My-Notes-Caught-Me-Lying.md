---
layout: post
author: Diyaz Yakubov
title: "My Notes Caught Me Lying"
date: 2027-01-06 08:00:00 UTC
description: "I ticked off a whole week in my planner. My own knowledge base checked the files and disagreed. Nine months of living with an AI-maintained Obsidian wiki."
background: /assets/images/posts/2027-01-06-My-Notes-Caught-Me-Lying/img-01.png
excerpt_separator: <!--more-->
tags: [obsidian, knowledge, ai, claude, productivity]
---
On Monday, 14 September, at 08:53, I opened my plan for the previous week and ticked everything. Every priority, every habit, every deliverable. It took about a minute.

<!--more-->

Nobody had asked for that report. I'm the only person who reads the file.

At least, I used to be.

## A quick recap

In April I [turned eight months of Obsidian notes into a wiki](/2026/04/07/I-Built-a-KarpathyStyle-Knowledge-Wiki-From-8-Months-of-Obsidian-Notes-Heres-How.html). I had 273 markdown files and couldn't find anything in them. Claude read them all and compiled 44 linked articles in one afternoon. The idea came from Andrej Karpathy: you feed the raw notes in, and the LLM owns the wiki.

I also gave it chores. Once a week it checks the wiki for broken links and stale pages. Once a week it closes my old plan, writes a short retro and drafts the next one.

I thought of it as a librarian. I had forgotten that librarians can read.

## The retro

The top priority that week was small: rewrite the template for my daily note. The old one was too heavy, and I had stopped filling it in.

The plan said done. So the retro went to look at the template.

The file had last been changed on 14 May.

Then it looked for the daily notes I had supposedly filled in on at least five days out of seven. It found zero. It wrote this into my own vault:

> A plan back-filled with ✅ the morning after isn't completion — it's the 7th-week failure wearing a checkmark.

It left my ticks where they were and put its own table underneath. I had claimed nine deliverables out of nine. It could verify two. One of those two was the retro itself.

## Why a tick is a bad sensor

An empty plan would have been fine. An empty plan is honest, and a retro can work with it: nothing happened, let's ask why. A week full of false ticks looks like success, so there's nothing to ask.

I would never accept this at work. If a service reports itself healthy while its last write was four months ago, I trust the write. My planner had been running on self-reported health checks the whole time.

So the rule changed: a tick only counts if something else can confirm it. A commit, a calendar event, a sent email, a changed file.

The following week I left the plan blank where nothing had happened. One planned item out of six had left a trace. It was my first honest week in a while, and it looked terrible.

A few days later I dropped the daily note completely. I had tried to fix it three weeks in a row, and it had been empty for eight. The retro now reads git, the calendar and file dates. The tracker that works is the one I don't have to fill in.

## Nine months in

![What I ticked against what the files said: 9 of 9 deliverables done, 2 of 9 verified; at least 5 of 7 daily notes, 0 found. The wiki behind it: 273 raw notes in, 66 articles, 1,213 working links](/assets/images/posts/2027-01-06-My-Notes-Caught-Me-Lying/img-02.png)

The wiki has 66 articles today, 1,213 working links, and a registry of 43 projects with the folder each one lives in. When I start on something, the AI reads the article first, including the options I already rejected. That alone saves me from having the same idea twice.

At the end of December I wanted to write a yearly retro and opened my goals note for 2026. It was empty. The year was still there, in the weekly files, with dates.

It isn't tidy. In the last check of the year, 44 of the 66 articles hadn't changed in a month. One outdated rule in my planning manual has been flagged seventeen times. I still haven't fixed it. The wiki is very good at noticing and has no power to make me care.

## If you want to try it

Keep your notes in plain files. Let the AI write the wiki, and stay out of it yourself. Then give it access to something you can't edit after the fact, like your git history or your calendar.

The last part is the one I'd skipped in April. Search is useful, and so are the links. But the biggest change came from a reader who checks.

I still tick boxes. I just know that somebody is going to look at the file.
