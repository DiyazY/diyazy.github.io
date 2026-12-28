---
layout: post
author: Diyaz Yakubov
title: "Twenty Days in Spain With Only an iPad"
date: 2027-01-06 08:00:00 UTC
description: "I left two MacBooks and a home lab running in Finland and worked from Spain on an iPad over Tailscale and VNC. What worked, what lagged, and the day my own AI agents locked me out."
excerpt_separator: <!--more-->
tags: [homelab, remote-work, ai, claude, productivity, technology]
---
For twenty days in Spain I worked on an iPad. My two MacBooks stayed at home in Finland, lids open and plugged in, next to a cabinet of small servers. Everything I'd normally do on a laptop I did through a screen in my hands, from about three thousand kilometres away.

<!--more-->

I didn't do it to prove a point about tablets. I wanted to travel light, and I wanted to reach all my machines, not just the one I happened to bring. Carrying two laptops through airports to keep both of them within reach felt wrong. So I left them where they were and took the device that weighs the least.

This post is how that works, how it felt, and the afternoon it went wrong in a way I hadn't planned for.

## What was left at home

Three groups of machines stayed on:

- **Two MacBooks.** These are my real workstations. Code, repositories, Claude Code sessions, browsers that are signed in to things, all of it lives on them.
- **The home lab.** Two Intel NUCs running a small K3s cluster, three NVIDIA Jetson boards for GPU work and local models, a handful of Raspberry Pis and a NAS. You can [walk around it in 3D](/homelab.html).
- **The network gear** that connects them: a mesh router and two switches.

The goal was simple to say. From anywhere, the iPad should reach any of these as if I were sitting at my desk.

## The problem: there is no front door

My internet provider puts my home connection behind carrier-grade NAT. My router doesn't get a public IPv4 address of its own. It shares one with other customers, so there is nothing for me to forward a port on. I tested IPv6 too: every machine has a public IPv6 address, but the router drops inbound connections, and a test from a phone on mobile data just timed out. The router's own VPN server can't work behind CGNAT either.

Honestly, I like that from the outside, my home has no address. It also means that the usual answers, "open port 22" or "forward VNC", are not available. And I wouldn't want them anyway.

## The answer: one private network for everything

I use [Tailscale](https://tailscale.com). It builds a private network, a "tailnet", out of WireGuard tunnels between your devices. The trick that matters behind CGNAT is that every device only makes *outgoing* connections. Nothing at home needs to be reachable from the internet. The devices meet through Tailscale's coordination servers and connect directly when they can, or through a relay when they can't.

My tailnet is built like this:

- **Both MacBooks and the iPad are members of the tailnet.** Each has its own Tailscale identity, so the iPad reaches each Mac directly by name.
- **Both NUCs are subnet routers.** Instead of installing Tailscale on every Pi and Jetson, the two NUCs advertise the whole lab subnet into the tailnet. From the iPad, a lab machine answers at its normal home address, through the tunnel. One NUC is the primary route. When I tested it by stopping Tailscale on that NUC, the other one took over in about sixteen seconds.
- **An access policy limits who can do what.** Only my own devices may reach the lab. The routers can't start a connection *to* my iPad or laptops. And a device I might share into the tailnet later gets nothing unless I add it on purpose.

Behind the tunnel, the lab keeps its usual locks. Every machine accepts SSH keys only, no passwords. Every machine runs a firewall that trusts a short list of exact addresses. Traffic that arrives through a subnet router looks like it comes from that router, which is on the list. So remote access didn't need a single new hole in the firewalls. The tunnel just ends at a machine the lab already trusts.

## What was on the iPad

Very little, on purpose:

- **Tailscale**, signed in to the same account as everything else.
- **[RealVNC Viewer](https://www.realvnc.com/en/connect/download/viewer/)**, connected to the **built-in Screen Sharing on macOS**. Screen Sharing is a VNC server that ships with the Mac. Switch it on in System Settings and there is nothing else to install on the Mac side. It is never exposed to the internet. The only way to reach it from outside is through the tailnet.
- **[iSH](https://ish.app)**, a small Linux shell for iPad, for SSH. When I needed a terminal on a NUC or a Jetson, and not a whole desktop, this was faster than opening a VNC session.
- **A Magic Keyboard.** It has no Escape key. If you use a terminal, vim or Claude Code, that is not a detail. iPadOS can remap a modifier key to Escape in the hardware keyboard settings. I set that up first thing.

## Keeping the Macs awake

A Mac that goes to sleep drops off the tailnet, and then there is no way to wake it from Spain. So both stayed plugged in, and each ran a small tool that stops it sleeping: one used Don't Sleep from Parallels Toolbox, the other the Caffeine app. I also left both lids open, just in case. A closed lid is one more thing that can put a Mac to sleep, and I didn't want to find out from Spain which setting I'd missed. Not elegant, but it worked for twenty days.

## What it felt like

The first time it felt like magic was when I realised I wasn't doing a reduced version of my work. I was doing all of it. Writing, coding, research runs on the Jetsons, reading dashboards, reviewing what my agents had done. In Spain the iPad showed the same desktop I'd left in Finland, with the same windows still open.

The annoying part was the delay. VNC over a long tunnel, on whatever internet the day gives you, is never as quick as a local screen. Usually a letter appeared about a second after I typed it. On a bad connection it took a couple of seconds. You can work like that, but you stop typing in a flow and start typing in bursts, then waiting for the screen to catch up. Scrolling and dragging feel the same way.

My honest summary is that you can work like this for a while, but not for a whole day. A few hours is comfortable. Eight hours of fine mouse work through a tablet is not something I'd recommend.

What surprised me is how much that matters less than it used to. Much of my work now goes like this: I describe a task, an agent does the long part on a Mac at home, and I come back to review it. That kind of work suits a small screen and a slow link. I don't need low latency to read a diff or approve a plan. The iPad became a place to steer from more than a place to do the work.

## The day my agents locked me out

One day during the trip I opened VNC to one of the MacBooks and got a black screen. The Mac was still on the tailnet, but the desktop didn't come back.

On a normal day you'd walk over and look at it. I was in Spain.

What I could still reach was the Claude desktop app on that Mac, from my phone. So I did the obvious thing and asked it to find out what was going on with the machine it was running on.

The report was not flattering to me. The Mac was under heavy memory pressure, badly enough that macOS had started stopping apps on its own. The cause was my own agent workflows. Over days of Claude Code sessions, things had piled up that no one had cleaned away:

- **Chrome instances** the agents had started for browser testing and never closed.
- **Old Claude sessions** and the tool processes behind them, still holding memory.
- **Git worktrees** made for isolated work, never removed after the work was merged.

Each one was small, but together they were enough to starve the screen-sharing server. I read the report and asked Claude to kill the leftover Chrome processes, close the stale sessions and remove the old worktrees. After that, VNC came back, and the desktop was there again.

Then came the part that actually fixed it. I changed how the agents work, so that they clean up after themselves: close the browser they opened when the test is done, end their own sessions, remove a worktree once its branch is finished, and be more careful about which tools they start at all. An agent that creates resources has to be responsible for releasing them. At my desk I'd never have noticed, because I restart things without thinking. From three thousand kilometres away, every leaked process stays leaked.

The part I keep thinking about is how I recovered. The thing that made the mess was also how I got back in. I couldn't see the screen, but I could still talk to an agent that could see the machine, and I could check what it found before letting it change anything. That's a strange new kind of remote access, and I'm not yet sure what I think of it. It got me back in.

## What I'd change next time

- **Watch memory on the workstations, not only the lab.** The lab has metrics and alerts. The Macs had nothing, and they were the ones that broke.
- **Clean-up rules for agents from day one**, not after the first incident.
- **A lighter client.** VNC gives me a full desktop when I often need much less: a terminal, a log, the state of a run, one button. I've been thinking about building a small mobile app that connects directly to my devices and gives only that bare minimum. Something like that may already exist, and I'll look before I build anything.

## Should you try it?

You don't need a home lab for this. You need one computer that stays on at home, Tailscale on it and on your tablet, and screen sharing switched on. That is an evening's setup, and it doesn't open anything on your router.

If you do try it, plan for three things I learned the hard way. The machine at home must not sleep. Latency will limit how long you can work comfortably. And whatever runs on that machine while you're away, agents included, has to clean up after itself, because you won't be there to do it.

I came back from Spain with a lighter bag and a slightly different idea of what my laptop is for. It isn't something I carry anymore. It's something I log in to.
