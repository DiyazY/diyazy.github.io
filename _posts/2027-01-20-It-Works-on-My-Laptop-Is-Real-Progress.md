---
layout: post
author: Diyaz Yakubov
title: "“It Works on My Laptop” Is Real Progress"
date: 2027-01-20 08:00:00 UTC
background: /assets/images/posts/2027-01-20-It-Works-on-My-Laptop-Is-Real-Progress/img-01.png
description: "You built an app with AI and got stuck before launch. You're closer than it feels. Eight questions that turn a vague fear into a list you can work through."
excerpt_separator: <!--more-->
tags: [vibe-coding, ai, startups, launch]
---
You had an idea, opened an AI tool, and a few evenings later there was an app. It had buttons, and they worked. Then you tried to put it in front of real people, and everything slowed down.

<!--more-->

Engineers like to joke about "it works on my laptop". I'd like to defend it. If you're not an engineer and you have something working on your laptop, you've turned an idea into a thing that other people can react to. That used to take a team or a budget. You did it yourself.

So if you've been "almost done" for weeks, I don't think you've failed at anything. You've reached a different kind of work, and nobody told you where it starts.

## Why the last stretch feels so different

AI tools are very good at making something that works once. Launching means it keeps working: for many people at the same time, with real money and real data, on the days when something goes wrong.

That's why the same prompts that carried you this far seem to stop helping. You ask for a fix and something else breaks. You become afraid to touch it. This is a normal place to be, and it doesn't mean your idea or your app is bad.

It also helps to know that the work ahead is not endless. The problems between a prototype and a launch are mostly the same handful every time.

## Eight questions

Here they are. You don't need to read code to ask them.

1. **Are your keys and passwords safe?** If a secret key is visible in the browser or in public code, someone else can use it on your bill, and some keys open your data too. If you find one, replace it with a new key. Hiding the old one isn't enough.
2. **Can one user see another user's data?** Find this one before launch, not after.
3. **Is sign-in done properly?** It should rest on a proven service, and private pages must really be private.
4. **Does every payment match an order?** Even if the customer closes the tab halfway.
5. **Could you get your data back?** A backup only counts once you've tried to restore it, into a separate copy and never over the live data.
6. **Can you release a change without fear?** And undo it in minutes if it goes wrong.
7. **Will you know when something breaks?** Ideally before a user writes to you.
8. **Can someone run up your bill?** One bot or one loop can burn through AI or hosting credits overnight.

If you answered "I don't know" to most of these, that's fine. Ten minutes ago you had a vague fear. Now you have a list, and a list can be worked through one line at a time.

## Two you can check today

**Make two accounts.** Sign in as the first user, create something, and copy the address of that page. Then open a private window, sign in as the second user and paste the address. If you can see the first user's data, you've found the most important thing to fix. Finding it now, with two test accounts, is a good day. If you can't see it, that's a good sign, though not proof: data can also leak behind the page, where this test doesn't look. And if the address is the same for every item, this test can't tell you anything, so put question two at the top of your list.

**Look for a spending limit.** Open the billing page of every service your app uses: the AI provider, the hosting, the database. Set a limit where there is one, and read what it does. Some limits really stop the service, which can also take your app offline. Others only send you an email. Where there's only an alert, set it low and send it somewhere you'll see it. It takes a few minutes and you'll sleep better.

When you ask your AI tool for a fix, ask for one thing at a time, and save a working version before each change. Your tool's version history or Git does this for code. Data needs its own backup. Small steps you can undo are how professional engineers stay calm too.

## It's fine to ask for help here

Some of these you can solve yourself, and you'll learn a lot doing it. Some are worth a second pair of eyes, especially when other people's data or money is involved.

That's why I made [Ship It](https://toptop.dev/ship-it). It's for founders and makers who aren't engineers and have a working prototype, even a messy one. It starts with a fixed-price review: you share the code and access to where it runs, and I go through it and tell you in plain language what's broken, what's risky and what's missing, in the order to fix it. After that you can finish it yourself with six weekly one-to-one sessions, or hand it to me to take live. And messy code is no reason to wait. It's normal for a prototype, and it's what the review is for.

But start with the two accounts. Whatever you find, you'll know more about your app tonight than you did this morning, and you'll be one line closer to letting people in.
