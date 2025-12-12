const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("NFTAuction", function () {
  let nftAuction;
  let myNFT;
  let mockERC20;
  let priceFeedETH;
  let priceFeedERC20;
  let owner;
  let seller;
  let bidder1;
  let bidder2;

  const DURATION = 3600; // 1 小时
  const STARTING_PRICE = ethers.parseEther("1.0");

  beforeEach(async function () {
    [owner, seller, bidder1, bidder2] = await ethers.getSigners();

    // 部署 NFT 合约
    const MyNFT = await ethers.getContractFactory("MyNFT");
    myNFT = await MyNFT.deploy(owner.address);

    // 部署 Mock ERC20
    const MockERC20 = await ethers.getContractFactory("MockERC20");
    mockERC20 = await MockERC20.deploy("TestToken", "TT");

    // 部署 Mock 价格预言机
    const MockPriceFeed = await ethers.getContractFactory("MockV3Aggregator");
    // ETH/USD 价格预言机（8 位小数，价格 $2000）
    priceFeedETH = await MockPriceFeed.deploy(8, 200000000000); // $2000
    // ERC20/USD 价格预言机（8 位小数，价格 $1）
    priceFeedERC20 = await MockPriceFeed.deploy(8, 100000000); // $1

    // 部署拍卖合约
    const NFTAuction = await ethers.getContractFactory("NFTAuction");
    nftAuction = await NFTAuction.deploy(owner.address);

    // 设置价格预言机
    await nftAuction.setPriceFeed(ethers.ZeroAddress, await priceFeedETH.getAddress());
    await nftAuction.setPriceFeed(await mockERC20.getAddress(), await priceFeedERC20.getAddress());

    // 铸造 NFT 给卖家
    await myNFT.connect(owner).mint(seller.address, "https://example.com/token/1");
  });

  describe("创建拍卖", function () {
    it("应该允许 NFT 所有者创建拍卖", async function () {
      const tokenId = 0;
      await myNFT.connect(seller).approve(await nftAuction.getAddress(), tokenId);

      await expect(
        nftAuction.connect(seller).createAuction(
          await myNFT.getAddress(),
          tokenId,
          DURATION,
          STARTING_PRICE,
          ethers.ZeroAddress // 使用以太坊支付
        )
      ).to.emit(nftAuction, "AuctionCreated");

      const auction = await nftAuction.getAuction(0);
      expect(auction.seller).to.equal(seller.address);
      expect(auction.nftContract).to.equal(await myNFT.getAddress());
      expect(auction.tokenId).to.equal(tokenId);
      expect(auction.startingPrice).to.equal(STARTING_PRICE);
      expect(await myNFT.ownerOf(tokenId)).to.equal(await nftAuction.getAddress());
    });

    it("应该不允许非所有者创建拍卖", async function () {
      const tokenId = 0;
      await expect(
        nftAuction.connect(bidder1).createAuction(
          await myNFT.getAddress(),
          tokenId,
          DURATION,
          STARTING_PRICE,
          ethers.ZeroAddress
        )
      ).to.be.revertedWith("Not the owner of NFT");
    });
  });

  describe("以太坊出价", function () {
    let auctionId;

    beforeEach(async function () {
      const tokenId = 0;
      await myNFT.connect(seller).approve(await nftAuction.getAddress(), tokenId);
      const tx = await nftAuction.connect(seller).createAuction(
        await myNFT.getAddress(),
        tokenId,
        DURATION,
        STARTING_PRICE,
        ethers.ZeroAddress
      );
      const receipt = await tx.wait();
      const event = receipt.logs.find(log => {
        try {
          return nftAuction.interface.parseLog(log).name === "AuctionCreated";
        } catch {
          return false;
        }
      });
      auctionId = nftAuction.interface.parseLog(event).args.auctionId;
    });

    it("应该允许用户使用以太坊出价", async function () {
      const bidAmount = ethers.parseEther("2.0");
      await expect(
        nftAuction.connect(bidder1).bidWithETH(auctionId, { value: bidAmount })
      ).to.emit(nftAuction, "BidPlaced");

      const auction = await nftAuction.getAuction(auctionId);
      expect(auction.highestBidder).to.equal(bidder1.address);
      expect(auction.highestBid).to.equal(bidAmount);
    });

    it("应该拒绝低于起拍价的出价", async function () {
      const bidAmount = ethers.parseEther("0.5");
      await expect(
        nftAuction.connect(bidder1).bidWithETH(auctionId, { value: bidAmount })
      ).to.be.revertedWith("Bid must be at least starting price");
    });

    it("应该拒绝低于当前最高价的出价", async function () {
      const bidAmount1 = ethers.parseEther("2.0");
      const bidAmount2 = ethers.parseEther("1.5");
      
      await nftAuction.connect(bidder1).bidWithETH(auctionId, { value: bidAmount1 });
      await expect(
        nftAuction.connect(bidder2).bidWithETH(auctionId, { value: bidAmount2 })
      ).to.be.revertedWith("Bid must be higher than current highest bid");
    });

    it("应该允许更高的出价替换之前的出价", async function () {
      const bidAmount1 = ethers.parseEther("2.0");
      const bidAmount2 = ethers.parseEther("3.0");
      
      await nftAuction.connect(bidder1).bidWithETH(auctionId, { value: bidAmount1 });
      await nftAuction.connect(bidder2).bidWithETH(auctionId, { value: bidAmount2 });

      const auction = await nftAuction.getAuction(auctionId);
      expect(auction.highestBidder).to.equal(bidder2.address);
      expect(auction.highestBid).to.equal(bidAmount2);
      
      // bidder1 应该可以撤回之前的出价
      expect(await nftAuction.pendingReturns(auctionId, bidder1.address)).to.equal(bidAmount1);
    });
  });

  describe("ERC20 出价", function () {
    let auctionId;

    beforeEach(async function () {
      const tokenId = 0;
      await myNFT.connect(seller).approve(await nftAuction.getAddress(), tokenId);
      const tx = await nftAuction.connect(seller).createAuction(
        await myNFT.getAddress(),
        tokenId,
        DURATION,
        ethers.parseEther("100"), // 100 个代币
        await mockERC20.getAddress()
      );
      const receipt = await tx.wait();
      const event = receipt.logs.find(log => {
        try {
          return nftAuction.interface.parseLog(log).name === "AuctionCreated";
        } catch {
          return false;
        }
      });
      auctionId = nftAuction.interface.parseLog(event).args.auctionId;

      // 给竞拍者代币
      await mockERC20.mint(bidder1.address, ethers.parseEther("10000"));
      await mockERC20.mint(bidder2.address, ethers.parseEther("10000"));
    });

    it("应该允许用户使用 ERC20 代币出价", async function () {
      const bidAmount = ethers.parseEther("200");
      await mockERC20.connect(bidder1).approve(await nftAuction.getAddress(), bidAmount);
      
      await expect(
        nftAuction.connect(bidder1).bidWithERC20(auctionId, bidAmount)
      ).to.emit(nftAuction, "BidPlaced");

      const auction = await nftAuction.getAuction(auctionId);
      expect(auction.highestBidder).to.equal(bidder1.address);
      expect(auction.highestBid).to.equal(bidAmount);
    });
  });

  describe("结束拍卖", function () {
    let auctionId;

    beforeEach(async function () {
      const tokenId = 0;
      await myNFT.connect(seller).approve(await nftAuction.getAddress(), tokenId);
      const tx = await nftAuction.connect(seller).createAuction(
        await myNFT.getAddress(),
        tokenId,
        DURATION,
        STARTING_PRICE,
        ethers.ZeroAddress
      );
      const receipt = await tx.wait();
      const event = receipt.logs.find(log => {
        try {
          return nftAuction.interface.parseLog(log).name === "AuctionCreated";
        } catch {
          return false;
        }
      });
      auctionId = nftAuction.interface.parseLog(event).args.auctionId;
    });

    it("应该在拍卖结束后转移 NFT 和资金", async function () {
      const bidAmount = ethers.parseEther("2.0");
      await nftAuction.connect(bidder1).bidWithETH(auctionId, { value: bidAmount });

      // 推进时间到拍卖结束
      await time.increase(DURATION + 1);

      const sellerBalanceBefore = await ethers.provider.getBalance(seller.address);
      await nftAuction.connect(owner).endAuction(auctionId);

      expect(await myNFT.ownerOf(0)).to.equal(bidder1.address);
      const sellerBalanceAfter = await ethers.provider.getBalance(seller.address);
      expect(sellerBalanceAfter - sellerBalanceBefore).to.be.closeTo(bidAmount, ethers.parseEther("0.1"));
    });

    it("如果没有出价，应该将 NFT 退还给卖家", async function () {
      await time.increase(DURATION + 1);
      await nftAuction.connect(owner).endAuction(auctionId);

      expect(await myNFT.ownerOf(0)).to.equal(seller.address);
    });
  });

  describe("价格计算", function () {
    it("应该正确计算以太坊的 USD 价格", async function () {
      const ethAmount = ethers.parseEther("1.0");
      const priceInUSD = await nftAuction.getPriceInUSD(ethers.ZeroAddress, ethAmount);
      // 1 ETH * $2000 = $2000，但需要考虑精度
      expect(priceInUSD).to.be.closeTo(ethers.parseEther("2000"), ethers.parseEther("0.1"));
    });

    it("应该正确计算 ERC20 代币的 USD 价格", async function () {
      const tokenAmount = ethers.parseEther("100");
      const priceInUSD = await nftAuction.getPriceInUSD(await mockERC20.getAddress(), tokenAmount);
      // 100 tokens * $1 = $100
      expect(priceInUSD).to.be.closeTo(ethers.parseEther("100"), ethers.parseEther("0.1"));
    });
  });
});

