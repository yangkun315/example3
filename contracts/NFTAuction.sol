// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@chainlink/contracts/src/v0.8/shared/interfaces/AggregatorV3Interface.sol";

/**
 * @title NFTAuction
 * @dev NFT 拍卖合约，支持 ERC20 和以太坊出价，使用 Chainlink 预言机获取价格
 */
contract NFTAuction is Ownable, ReentrancyGuard {
    // 拍卖结构体
    struct Auction {
        address seller;           // 卖家地址
        address nftContract;       // NFT 合约地址
        uint256 tokenId;           // NFT token ID
        uint256 startTime;         // 拍卖开始时间
        uint256 endTime;           // 拍卖结束时间
        uint256 startingPrice;     // 起拍价（以 wei 为单位）
        address paymentToken;      // 支付代币地址（address(0) 表示以太坊）
        address highestBidder;     // 当前最高出价者
        uint256 highestBid;        // 当前最高出价
        bool ended;                // 拍卖是否已结束
    }

    // 拍卖 ID => 拍卖信息
    mapping(uint256 => Auction) public auctions;
    
    // 拍卖 ID 计数器
    uint256 private _auctionIdCounter;
    
    // Chainlink 价格预言机地址映射
    // tokenAddress => priceFeedAddress
    mapping(address => address) public priceFeeds;
    
    // 出价者可以撤回的出价金额
    mapping(uint256 => mapping(address => uint256)) public pendingReturns;

    // 事件
    event AuctionCreated(
        uint256 indexed auctionId,
        address indexed seller,
        address indexed nftContract,
        uint256 tokenId,
        uint256 startTime,
        uint256 endTime,
        uint256 startingPrice,
        address paymentToken
    );

    event BidPlaced(
        uint256 indexed auctionId,
        address indexed bidder,
        uint256 bidAmount,
        uint256 bidAmountInUSD
    );

    event AuctionEnded(
        uint256 indexed auctionId,
        address indexed winner,
        uint256 finalBid
    );

    event PriceFeedUpdated(address indexed token, address indexed priceFeed);

    constructor(address initialOwner) Ownable(initialOwner) {}

    /**
     * @dev 设置价格预言机地址
     * @param token 代币地址（address(0) 表示以太坊）
     * @param priceFeed Chainlink 价格预言机地址
     */
    function setPriceFeed(address token, address priceFeed) external onlyOwner {
        priceFeeds[token] = priceFeed;
        emit PriceFeedUpdated(token, priceFeed);
    }

    /**
     * @dev 创建拍卖
     * @param nftContract NFT 合约地址
     * @param tokenId NFT token ID
     * @param duration 拍卖持续时间（秒）
     * @param startingPrice 起拍价
     * @param paymentToken 支付代币地址（address(0) 表示以太坊）
     */
    function createAuction(
        address nftContract,
        uint256 tokenId,
        uint256 duration,
        uint256 startingPrice,
        address paymentToken
    ) external returns (uint256) {
        require(duration > 0, "Duration must be greater than 0");
        require(startingPrice > 0, "Starting price must be greater than 0");

        // 确保调用者是 NFT 的所有者
        IERC721 nft = IERC721(nftContract);
        require(nft.ownerOf(tokenId) == msg.sender, "Not the owner of NFT");
        
        // 将 NFT 转移到合约
        nft.transferFrom(msg.sender, address(this), tokenId);

        uint256 auctionId = _auctionIdCounter;
        _auctionIdCounter++;

        auctions[auctionId] = Auction({
            seller: msg.sender,
            nftContract: nftContract,
            tokenId: tokenId,
            startTime: block.timestamp,
            endTime: block.timestamp + duration,
            startingPrice: startingPrice,
            paymentToken: paymentToken,
            highestBidder: address(0),
            highestBid: 0,
            ended: false
        });

        emit AuctionCreated(
            auctionId,
            msg.sender,
            nftContract,
            tokenId,
            block.timestamp,
            block.timestamp + duration,
            startingPrice,
            paymentToken
        );

        return auctionId;
    }

    /**
     * @dev 使用以太坊出价
     * @param auctionId 拍卖 ID
     */
    function bidWithETH(uint256 auctionId) external payable nonReentrant {
        Auction storage auction = auctions[auctionId];
        require(!auction.ended, "Auction already ended");
        require(block.timestamp >= auction.startTime, "Auction not started");
        require(block.timestamp < auction.endTime, "Auction already ended");
        require(auction.paymentToken == address(0), "This auction uses ERC20 token");
        require(msg.value > auction.highestBid, "Bid must be higher than current highest bid");
        require(msg.value >= auction.startingPrice, "Bid must be at least starting price");

        // 退还前一个最高出价者的资金
        if (auction.highestBidder != address(0)) {
            pendingReturns[auctionId][auction.highestBidder] += auction.highestBid;
        }

        auction.highestBidder = msg.sender;
        auction.highestBid = msg.value;

        // 获取以太坊价格（USD）
        uint256 bidAmountInUSD = getPriceInUSD(address(0), msg.value);

        emit BidPlaced(auctionId, msg.sender, msg.value, bidAmountInUSD);
    }

    /**
     * @dev 使用 ERC20 代币出价
     * @param auctionId 拍卖 ID
     * @param bidAmount 出价金额
     */
    function bidWithERC20(uint256 auctionId, uint256 bidAmount) external nonReentrant {
        Auction storage auction = auctions[auctionId];
        require(!auction.ended, "Auction already ended");
        require(block.timestamp >= auction.startTime, "Auction not started");
        require(block.timestamp < auction.endTime, "Auction already ended");
        require(auction.paymentToken != address(0), "This auction uses ETH");
        require(bidAmount > auction.highestBid, "Bid must be higher than current highest bid");
        require(bidAmount >= auction.startingPrice, "Bid must be at least starting price");

        // 转移代币到合约
        IERC20 token = IERC20(auction.paymentToken);
        require(token.transferFrom(msg.sender, address(this), bidAmount), "Token transfer failed");

        // 退还前一个最高出价者的代币
        if (auction.highestBidder != address(0)) {
            pendingReturns[auctionId][auction.highestBidder] += auction.highestBid;
            require(token.transfer(auction.highestBidder, auction.highestBid), "Refund failed");
        }

        auction.highestBidder = msg.sender;
        auction.highestBid = bidAmount;

        // 获取代币价格（USD）
        uint256 bidAmountInUSD = getPriceInUSD(auction.paymentToken, bidAmount);

        emit BidPlaced(auctionId, msg.sender, bidAmount, bidAmountInUSD);
    }

    /**
     * @dev 撤回出价（仅适用于以太坊出价）
     * @param auctionId 拍卖 ID
     */
    function withdraw(uint256 auctionId) external nonReentrant {
        uint256 amount = pendingReturns[auctionId][msg.sender];
        require(amount > 0, "No funds to withdraw");

        pendingReturns[auctionId][msg.sender] = 0;
        (bool success, ) = payable(msg.sender).call{value: amount}("");
        require(success, "Withdrawal failed");
    }

    /**
     * @dev 结束拍卖
     * @param auctionId 拍卖 ID
     */
    function endAuction(uint256 auctionId) external nonReentrant {
        Auction storage auction = auctions[auctionId];
        require(!auction.ended, "Auction already ended");
        require(
            block.timestamp >= auction.endTime || auction.highestBidder != address(0),
            "Auction not ended yet"
        );

        auction.ended = true;

        IERC721 nft = IERC721(auction.nftContract);

        if (auction.highestBidder != address(0)) {
            // 有出价者，转移 NFT 给出价最高者
            nft.transferFrom(address(this), auction.highestBidder, auction.tokenId);

            // 转移资金给卖家
            if (auction.paymentToken == address(0)) {
                // 以太坊支付
                (bool success, ) = payable(auction.seller).call{value: auction.highestBid}("");
                require(success, "Transfer to seller failed");
            } else {
                // ERC20 代币支付
                IERC20 token = IERC20(auction.paymentToken);
                require(
                    token.transfer(auction.seller, auction.highestBid),
                    "Transfer to seller failed"
                );
            }
        } else {
            // 没有出价者，将 NFT 退还给卖家
            nft.transferFrom(address(this), auction.seller, auction.tokenId);
        }

        emit AuctionEnded(auctionId, auction.highestBidder, auction.highestBid);
    }

    /**
     * @dev 获取代币或以太坊的 USD 价格
     * @param token 代币地址（address(0) 表示以太坊）
     * @param amount 数量（以 wei 或代币最小单位为单位）
     * @return priceInUSD 以 USD 为单位的价格（8 位小数）
     */
    function getPriceInUSD(address token, uint256 amount) public view returns (uint256) {
        address priceFeedAddress = priceFeeds[token];
        require(priceFeedAddress != address(0), "Price feed not set for this token");

        AggregatorV3Interface priceFeed = AggregatorV3Interface(priceFeedAddress);
        (, int256 price, , , ) = priceFeed.latestRoundData();
        require(price > 0, "Invalid price data");

        // price 是 8 位小数的 USD 价格
        // amount 是 18 位小数的代币数量（以太坊或大多数 ERC20）
        // 计算: (amount * price) / 10^8
        // 但由于 amount 是 18 位小数，price 是 8 位小数，所以结果是 10 位小数
        // 为了保持精度，我们使用更大的分母
        return (amount * uint256(price)) / 1e8;
    }

    /**
     * @dev 获取拍卖信息
     */
    function getAuction(uint256 auctionId) external view returns (Auction memory) {
        return auctions[auctionId];
    }

    /**
     * @dev 获取下一个拍卖 ID
     */
    function getNextAuctionId() external view returns (uint256) {
        return _auctionIdCounter;
    }
}

